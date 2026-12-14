#!/usr/bin/env python3
"""Generate images locally or prepare captions for the official SDXL LoRA trainer."""
from __future__ import annotations

import argparse
import hashlib
import json
import math
import shutil
import subprocess
import sys
import tempfile
from dataclasses import dataclass
from pathlib import Path, PureWindowsPath
from urllib.request import urlopen


@dataclass(frozen=True)
class Profile:
    pipeline: str
    model: str
    revision: str
    size: int
    steps: int
    guidance: float
    alignment: int = 8


SDXL = Profile("StableDiffusionXLPipeline", "stabilityai/stable-diffusion-xl-base-1.0",
               "462165984030d82259a11f4367a4eed129e94a7b", 1024, 25, 5.0)
PROFILES = {
    "sd15": Profile("StableDiffusionPipeline", "stable-diffusion-v1-5/stable-diffusion-v1-5",
                    "451f4fe16113bff5a5d2269ed5ad43b0592e9a14", 512, 25, 7.5),
    "sdxl": SDXL,
    "sdxl-lcm": Profile(SDXL.pipeline, SDXL.model, SDXL.revision, 1024, 4, 0),
    "flux-schnell": Profile("FluxPipeline", "black-forest-labs/FLUX.1-schnell",
                           "169573f54945f633efbe126a40a5676b4228363c", 1024, 4, 0, 16),
}
LCM_ADAPTER = {
    "source": "latent-consistency/lcm-lora-sdxl",
    "revision": "a18548dd4956b174ec5b0d78d340c8dae0a129cd",
    "weight_name": "pytorch_lora_weights.safetensors",
    "name": "lcm",
    "scale": 1.0,
}
DIFFUSERS_COMMIT = "423ab90580b2847998591669b8326f47b6d14d8b"
TRAINER_URL = (
    f"https://raw.githubusercontent.com/huggingface/diffusers/{DIFFUSERS_COMMIT}/"
    "examples/text_to_image/train_text_to_image_lora_sdxl.py"
)
TRAINER_SHA256 = "3756b2e1bd253c75d25e3a597276e1cfe9445b27cc2ff03442e9c80acecd8a18"
IMAGE_FORMATS = {".png": "PNG", ".jpg": "JPEG", ".jpeg": "JPEG", ".webp": "WEBP"}


class CliError(Exception):
    pass


def output_path(value: Path) -> Path:
    path = value.parent.resolve() / value.name
    if path.exists() or path.is_symlink():
        raise CliError(f"Output already exists: {path}")
    return path


def positive_int(value: str) -> int:
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError("expected a positive integer")
    return number


def json_rows(path: Path):
    with path.open(encoding="utf-8-sig") as stream:
        for line_number, line in enumerate(stream, 1):
            if not line.strip():
                continue
            location = f"{path.name} line {line_number}"
            try:
                row = json.loads(line)
            except ValueError as error:
                raise CliError(f"{location}: invalid JSON ({error})") from error
            if not isinstance(row, dict):
                raise CliError(f"{location}: expected a JSON object")
            yield location, row


def nonempty_text(row: dict, field: str, location: str) -> str:
    value = row.get(field)
    if not isinstance(value, str) or not value.strip():
        raise CliError(f"{location}: {field} must be nonempty text")
    return value.strip()


def image_file(folder: Path, filename: str, location: str) -> Path:
    windows_name = PureWindowsPath(filename)
    path = folder / filename
    if (filename != path.name or filename != windows_name.name or windows_name.drive
            or path.suffix.lower() not in IMAGE_FORMATS):
        raise CliError(f"{location}: expected a PNG, JPEG or WebP filename within {folder}")
    if not path.is_file() or path.is_symlink():
        raise CliError(f"{location}: image must be a regular file within {folder}: {filename}")
    return path


def prepare(args):
    output = output_path(args.output)
    if not args.images.is_dir():
        raise CliError(f"Image directory does not exist: {args.images}")
    images = args.images.resolve()
    entries = []
    used_images = set()
    for index, (location, row) in enumerate(json_rows(args.examples), 1):
        captions = {field: nonempty_text(row, field, location) for field in ("prompt", "response")}
        if "image" in row:
            filename = nonempty_text(row, "image", location)
        else:
            matches = [path for path in images.glob(f"{index}.*") if path.suffix.lower() in IMAGE_FORMATS]
            if len(matches) != 1:
                raise CliError(f"{location}: expected one image named {index}.png, {index}.jpg, or equivalent")
            filename = matches[0].name
        source = image_file(images, filename, location)
        if source in used_images:
            raise CliError(f"{location}: image used more than once: {filename}")
        used_images.add(source)
        stored_name = f"{index:06d}{source.suffix.lower()}"
        entries.append((source, location, {"file_name": stored_name, "text": captions[args.caption_field]}))
    if not entries:
        raise CliError("Examples file is empty")

    try:
        from PIL import Image
    except ImportError as error:
        raise CliError("Install Pillow first with python -m pip install Pillow") from error

    output.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".distill-images-", dir=output.parent) as temporary:
        staged = Path(temporary)
        for source, location, row in entries:
            copy = staged / row["file_name"]
            shutil.copyfile(source, copy)
            try:
                with Image.open(copy) as image:
                    if image.format != IMAGE_FORMATS[source.suffix.lower()] or getattr(image, "n_frames", 1) != 1:
                        raise CliError(f"{location}: expected one still image matching its file extension: {source.name}")
                    image.load()
            except (OSError, ValueError, Image.DecompressionBombError) as error:
                raise CliError(f"{location}: cannot decode image {source.name}: {error}") from error
        metadata = staged / "metadata.jsonl"
        with metadata.open("w", encoding="utf-8", newline="\n") as stream:
            for _, _, row in entries:
                stream.write(json.dumps(row, ensure_ascii=False) + "\n")
        output.mkdir()
        try:
            for _, _, row in entries:
                (staged / row["file_name"]).rename(output / row["file_name"])
            metadata.rename(output / metadata.name)
        except OSError:
            shutil.rmtree(output)
            raise
    print(f"Prepared {len(entries)} captioned images in {output}")


def generation_plan(args):
    profile = PROFILES[args.profile]
    width = args.width if args.width is not None else profile.size
    height = args.height if args.height is not None else profile.size
    if width % profile.alignment or height % profile.alignment:
        raise CliError(f"Width and height must be multiples of {profile.alignment} for {args.profile}")
    if not args.prompt.strip():
        raise CliError("Prompt must be nonempty")
    if not 0 <= args.seed < 2**63:
        raise CliError("Seed must be between 0 and 2^63 - 1")
    steps = args.steps if args.steps is not None else profile.steps
    guidance = args.guidance if args.guidance is not None else profile.guidance
    if not math.isfinite(guidance) or guidance < 0:
        raise CliError("Guidance must be a finite nonnegative number")
    if args.profile == "sdxl-lcm" and (not 2 <= steps <= 8 or not (guidance == 0 or 1 <= guidance <= 2)):
        raise CliError("SDXL LCM expects 2 to 8 steps and guidance 0 or between 1 and 2")
    if args.profile == "flux-schnell" and guidance != 0:
        raise CliError("FLUX.1-schnell requires guidance 0")
    if args.offload and args.device not in ("cuda", "auto"):
        raise CliError("CPU offload requires a CUDA execution device")
    output = output_path(args.output)
    if output.suffix.lower() != ".png":
        raise CliError("Output filename must end in .png")

    adapters = [LCM_ADAPTER] if args.profile == "sdxl-lcm" else []
    if args.lora_scale is not None and args.lora is None:
        raise CliError("--lora-scale requires --lora")
    if args.lora is not None:
        lora = args.lora.resolve()
        if lora.suffix.lower() != ".safetensors" or not lora.is_file():
            raise CliError("--lora must point to an existing local .safetensors file")
        scale = args.lora_scale if args.lora_scale is not None else 1.0
        if not math.isfinite(scale) or scale < 0:
            raise CliError("LoRA scale must be a finite nonnegative number")
        adapters.append({"source": str(lora.parent), "revision": None, "weight_name": lora.name,
                         "name": "style", "scale": scale})
    return {
        "profile": args.profile, "model": profile.model, "revision": profile.revision,
        "pipeline": profile.pipeline, "scheduler": "LCMScheduler" if args.profile == "sdxl-lcm" else "base",
        "prompt": args.prompt, "width": width, "height": height, "steps": steps, "guidance": guidance,
        "seed": args.seed, "device": args.device, "offload": args.offload, "offline": args.offline,
        "adapters": adapters, "output": str(output),
    }


def generate(args):
    plan = generation_plan(args)
    if args.dry_run:
        print(json.dumps(plan, indent=2, ensure_ascii=False))
        return
    try:
        import diffusers
        import torch
        pipeline_class = getattr(diffusers, plan["pipeline"])
    except (ImportError, RuntimeError) as error:
        raise CliError(f"Install the generation requirements in this Python environment: {error}") from error

    cuda = torch.cuda.is_available()
    mps = torch.backends.mps.is_available()
    device = plan["device"]
    if device == "auto":
        device = "cuda" if cuda else "mps" if mps else "cpu"
    if (device == "cuda" and not cuda) or (device == "mps" and not mps):
        raise CliError(f"{device} is unavailable in this PyTorch installation")
    if plan["offload"] and device != "cuda":
        raise CliError("CPU offload requires a CUDA execution device")
    flux = args.profile == "flux-schnell"
    dtype = torch.float32
    if device == "cuda":
        if flux:
            if not torch.cuda.is_bf16_supported(including_emulation=False):
                raise CliError("FLUX.1-schnell on CUDA requires native bfloat16 support in this kit")
            dtype = torch.bfloat16
        else:
            dtype = torch.float16
    options = {"variant": "fp16"} if dtype == torch.float16 else {}
    call_options = {"max_sequence_length": 256} if flux else {}
    try:
        pipe = pipeline_class.from_pretrained(
            plan["model"], revision=plan["revision"], dtype=dtype, use_safetensors=True,
            local_files_only=plan["offline"], **options,
        )
        if plan["scheduler"] == "LCMScheduler":
            pipe.scheduler = diffusers.LCMScheduler.from_config(pipe.scheduler.config)
        for adapter in plan["adapters"]:
            pipe.load_lora_weights(
                adapter["source"], revision=adapter["revision"], weight_name=adapter["weight_name"],
                use_safetensors=True, local_files_only=plan["offline"], adapter_name=adapter["name"],
            )
        if plan["adapters"]:
            pipe.set_adapters([adapter["name"] for adapter in plan["adapters"]],
                              adapter_weights=[adapter["scale"] for adapter in plan["adapters"]])
        if plan["offload"] == "model":
            pipe.enable_model_cpu_offload(device=device)
        elif plan["offload"] == "sequential":
            pipe.enable_sequential_cpu_offload(device=device)
        else:
            pipe.to(device)
        if plan["offload"]:
            pipe.vae.enable_tiling()
        image = pipe(
            prompt=plan["prompt"], width=plan["width"], height=plan["height"],
            num_inference_steps=plan["steps"], guidance_scale=plan["guidance"],
            generator=torch.Generator(device="cpu").manual_seed(plan["seed"]), **call_options,
        ).images[0]
    except (RuntimeError, OSError, ValueError) as error:
        raise CliError(f"Generation failed for {args.profile} on {device}: {error}") from error

    output = Path(plan["output"])
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("xb") as stream:
        try:
            image.save(stream, format="PNG")
        except (OSError, ValueError):
            stream.close()
            output.unlink()
            raise
    print(f"Saved {output}")


def training_plan(args):
    output = output_path(args.output)
    dataset = args.dataset.resolve()
    if dataset in output.parents:
        raise CliError("Choose an output directory outside the dataset")
    images = set()
    for location, row in json_rows(dataset / "metadata.jsonl"):
        image = image_file(dataset, nonempty_text(row, "file_name", location), location)
        nonempty_text(row, "text", location)
        if image in images:
            raise CliError(f"{location}: repeated image: {image.name}")
        images.add(image)
    if not images:
        raise CliError("Dataset metadata is empty")
    local_images = {path for path in dataset.rglob("*") if path.is_file() and path.suffix.lower() in IMAGE_FORMATS}
    if local_images != images:
        raise CliError("Dataset contains image files outside its metadata; use the directory created by prepare")
    if args.resolution < 64 or args.resolution % 8:
        raise CliError("Training resolution must be at least 64 and a multiple of 8")
    if not 0 <= args.seed < 2**32:
        raise CliError("Training seed must be between 0 and 2^32 - 1")
    arguments = [
        "--pretrained_model_name_or_path", SDXL.model, "--revision", SDXL.revision, "--variant", "fp16",
        "--train_data_dir", str(dataset), "--output_dir", str(output), "--image_column", "image",
        "--caption_column", "text", "--resolution", str(args.resolution), "--center_crop",
        "--train_batch_size", "1", "--gradient_accumulation_steps", str(args.accumulate),
        "--gradient_checkpointing", "--mixed_precision", args.mixed_precision, "--rank", str(args.rank),
        "--max_train_steps", str(args.steps), "--checkpointing_steps", str(args.checkpoint_every),
        "--learning_rate", "1e-4", "--report_to", "tensorboard", "--seed", str(args.seed),
    ]
    return {
        "dataset": str(dataset), "output": str(output), "image_count": len(images),
        "script_url": TRAINER_URL, "script_sha256": TRAINER_SHA256, "arguments": arguments,
    }


def fetch_trainer(path: Path):
    with urlopen(TRAINER_URL, timeout=30) as response:
        script = response.read(200_000)
    if hashlib.sha256(script).hexdigest() != TRAINER_SHA256:
        raise CliError("Upstream trainer failed SHA-256 verification")
    path.write_bytes(script)


def train(args):
    plan = training_plan(args)
    if args.dry_run:
        print(json.dumps(plan, indent=2, ensure_ascii=False))
        return
    try:
        import torch
    except ImportError as error:
        raise CliError("Install PyTorch and the training requirements first") from error
    if not torch.cuda.is_available():
        raise CliError("This SDXL training launcher requires a CUDA-capable PyTorch installation")
    if args.mixed_precision == "bf16" and not torch.cuda.is_bf16_supported(including_emulation=False):
        raise CliError("This CUDA device requires --mixed-precision fp16")
    with tempfile.TemporaryDirectory(prefix="distill-trainer-") as temporary:
        script = Path(temporary) / "train_text_to_image_lora_sdxl.py"
        fetch_trainer(script)
        output = Path(plan["output"])
        output.mkdir(parents=True)
        (output / "training-plan.json").write_text(json.dumps(plan, indent=2) + "\n", encoding="utf-8")
        result = subprocess.run([sys.executable, str(script), *plan["arguments"]], check=False)
        if result.returncode:
            raise CliError(f"Upstream trainer exited with code {result.returncode}. See logs above and artifacts in {output}")
    artifact = output / "pytorch_lora_weights.safetensors"
    if not artifact.is_file():
        raise CliError(f"Trainer finished without writing {artifact}")
    print(f"Saved {artifact}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True)
    generation = commands.add_parser("generate", help="Generate a PNG with a supported base model")
    generation.add_argument("--profile", choices=PROFILES, default="sdxl")
    generation.add_argument("--prompt", required=True)
    generation.add_argument("--output", type=Path, default=Path("outputs/image.png"))
    generation.add_argument("--width", type=positive_int)
    generation.add_argument("--height", type=positive_int)
    generation.add_argument("--steps", type=positive_int)
    generation.add_argument("--guidance", type=float)
    generation.add_argument("--seed", type=int, default=42)
    generation.add_argument("--device", choices=("auto", "cuda", "mps", "cpu"), default="auto")
    generation.add_argument("--offload", choices=("model", "sequential"), help="Keep inactive weights in system RAM (CUDA)")
    generation.add_argument("--lora", type=Path, help="Local Safetensors adapter for the chosen model family")
    generation.add_argument("--lora-scale", type=float)
    generation.add_argument("--offline", action="store_true", help="Require locally cached model and adapter weights")
    generation.add_argument("--dry-run", action="store_true", help="Print the plan without imports, network access or writes")
    generation.set_defaults(run=generate)

    preparation = commands.add_parser("prepare", help="Match images to examples and write a captioned ImageFolder")
    preparation.add_argument("--examples", type=Path, required=True)
    preparation.add_argument("--images", type=Path, required=True)
    preparation.add_argument("--output", type=Path, required=True)
    preparation.add_argument("--caption-field", choices=("prompt", "response"), default="response")
    preparation.set_defaults(run=prepare)

    training = commands.add_parser("train", help="Launch the official SDXL text-to-image LoRA trainer on CUDA")
    training.add_argument("--dataset", type=Path, required=True)
    training.add_argument("--output", type=Path, required=True)
    training.add_argument("--steps", type=positive_int, default=400)
    training.add_argument("--resolution", type=positive_int, default=1024)
    training.add_argument("--rank", type=positive_int, default=16)
    training.add_argument("--accumulate", type=positive_int, default=4)
    training.add_argument("--checkpoint-every", type=positive_int, default=100)
    training.add_argument("--mixed-precision", choices=("fp16", "bf16"), default="fp16")
    training.add_argument("--seed", type=int, default=42)
    training.add_argument("--dry-run", action="store_true", help="Validate the dataset and print the trainer arguments without launching")
    training.set_defaults(run=train)
    args = parser.parse_args()
    try:
        args.run(args)
    except (CliError, OSError, ValueError) as error:
        parser.exit(2, f"error: {error}\n")


if __name__ == "__main__":
    main()
