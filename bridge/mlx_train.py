#!/usr/bin/env python3
"""Train a local causal text checkpoint with MLX-LM on Apple Silicon."""

import argparse
from importlib.metadata import PackageNotFoundError, version
import json
import math
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys

from bridge import print_json, read_examples
from bridge_common import BridgeError, new_directory, read_json, require

MLX_LM_VERSION = "0.31.3"
METHODS = ("lora", "dora", "qlora", "full")


def positive_int(value):
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError("must be a positive integer")
    return number


def training_options(parser):
    parser.add_argument("--iters", type=positive_int, default=100)
    parser.add_argument("--batch-size", type=positive_int, default=1)
    parser.add_argument("--learning-rate", type=float, default=1e-5)
    parser.add_argument("--max-seq-length", type=positive_int, default=512)


def model_checkpoint(path, *, quantized=False):
    require(path.is_dir(), f"Model must be a local directory: {path}")
    config = read_json(path / "config.json")
    require(isinstance(config, dict) and isinstance(config.get("model_type"), str)
            and config["model_type"].strip(), f"{path}/config.json needs a model_type")
    require(config.get("model_file") is None, "Custom MLX model code is unsupported")
    text_config = config.get("text_config") or {}
    require(isinstance(text_config, dict), f"{path}/config.json contains invalid text_config")
    is_quantized = any(c.get("quantization") is not None or c.get("quantization_config")
                       or c.get("quantize_activations") for c in (config, text_config))
    require(is_quantized == quantized,
            f"{path}: expected a {'quantized' if quantized else 'floating-point'} checkpoint")
    require(any(shard.is_file() and shard.stat().st_size > 0
                for shard in path.glob("model*.safetensors")), f"{path}: no model Safetensors weights")
    require((path / "tokenizer_config.json").is_file(), f"{path}: missing tokenizer_config.json")
    return config


def chat_rows(rows):
    for row in rows:
        messages = []
        if "system" in row:
            messages.append({"role": "system", "content": row["system"]})
        messages.extend((
            {"role": "user", "content": row["prompt"]},
            {"role": "assistant", "content": row["response"]},
        ))
        yield {"messages": messages}


def make_plan(args):
    source = args.model.expanduser().resolve()
    examples = args.examples.expanduser().resolve()
    output = args.output.expanduser().absolute()
    require(not output.exists() and not output.is_symlink(), f"Output already exists: {output}")
    output = output.resolve()
    require(not output.is_relative_to(source), "Output must be outside the base checkpoint")
    model_checkpoint(source)
    rows, digest = read_examples(examples)
    require(len(rows) >= args.batch_size,
            f"{examples}: found {len(rows)} training rows for batch size {args.batch_size}")
    require(args.max_seq_length >= 2, "max-seq-length must be at least 2")
    require(math.isfinite(args.learning_rate) and args.learning_rate > 0,
            "learning-rate must be finite and positive")
    method = args.method
    standalone = args.standalone or method == "full"
    base = output / "base-4bit" if method == "qlora" else source
    adapter = output / "adapter" if method != "full" else None
    model = output / "model" if standalone else None
    mlx = [sys.executable, "-m", "mlx_lm"]
    data = output / ".work" / "train.jsonl"
    commands = []
    if method == "qlora":
        commands.append([*mlx, "convert", "--hf-path", str(source), "--mlx-path", str(base),
                         "--quantize", "--q-bits", "4", "--q-group-size", "64"])
    commands.append([
        sys.executable, str(Path(__file__).resolve()), "_train",
        "--model", str(base), "--method", method, "--examples", str(data),
        "--output", str(adapter or model), "--iters", str(args.iters),
        "--batch-size", str(args.batch_size), "--learning-rate", str(args.learning_rate),
        "--max-seq-length", str(args.max_seq_length),
    ])
    if adapter is not None and model is not None:
        fuse = [*mlx, "fuse", "--model", str(base), "--adapter-path", str(adapter),
                "--save-path", str(model)]
        if method == "qlora":
            fuse.append("--dequantize")
        commands.append(fuse)
    return {
        "status": "dry_run",
        "mlx_lm_version": MLX_LM_VERSION,
        "method": method,
        "source_model": str(source),
        "training_base": str(base),
        "examples": len(rows),
        "examples_sha256": digest,
        "output": str(output),
        "adapter": str(adapter) if adapter is not None else None,
        "standalone": str(model) if model is not None else None,
        "commands": commands,
    }, rows


def checked_dataset(rows, tokenizer, max_length, context_length):
    from mlx_lm.tuner.datasets import CacheDataset, ChatDataset

    dataset = CacheDataset(ChatDataset(rows, tokenizer, mask_prompt=True))
    for index, row in enumerate(rows):
        label = f"Training example {index + 1}"
        tokens, offset = dataset[index]
        prefix = tokenizer.apply_chat_template(
            row["messages"][:-1], add_generation_prompt=True, return_dict=False,
        )
        require(0 < offset < len(tokens) and prefix == tokens[:offset],
                f"{label}: the chat template does not yield an aligned assistant completion")
        require(len(tokens) <= max_length, f"{label}: {len(tokens)} tokens exceed max-seq-length")
        require(not context_length or len(tokens) <= context_length,
                f"{label}: {len(tokens)} tokens exceed the model context length")
    return dataset


def train_worker(args):
    import mlx.core as mx
    import mlx.nn as nn
    from mlx.optimizers import Adam
    from mlx_lm.models.switch_layers import QuantizedSwitchLinear
    from mlx_lm.tuner import TrainingArgs, linear_to_lora_layers, train
    from mlx_lm.tuner.trainer import default_loss
    from mlx_lm.tuner.utils import print_trainable_parameters
    from mlx_lm.utils import load, save
    import numpy as np

    quantized = args.method == "qlora"
    model_checkpoint(args.model, quantized=quantized)
    np.random.seed(0)
    mx.random.seed(0)
    model, tokenizer, config = load(
        args.model, tokenizer_config={"trust_remote_code": False, "local_files_only": True},
        return_config=True,
    )
    if quantized:
        require(any(isinstance(layer, (nn.QuantizedLinear, QuantizedSwitchLinear))
                    for _, layer in model.named_modules()),
                "QLoRA requires compatible quantized linear modules")
    with args.examples.open(encoding="utf-8") as handle:
        rows = [json.loads(line) for line in handle]
    dataset = checked_dataset(rows, tokenizer, args.max_seq_length,
                              config.get("max_position_embeddings"))
    full = args.method == "full"
    lora_parameters = {"rank": 8, "dropout": 0.0, "scale": 20.0}
    if full:
        model.unfreeze()
        # The upstream trainer writes trainable parameters even for a full update.
        adapter_file = args.examples.parent / "full-weights.safetensors"
    else:
        model.freeze()
        name = "dora" if args.method == "dora" else "lora"
        linear_to_lora_layers(model, -1, lora_parameters, use_dora=name == "dora")
        args.output.mkdir()
        config_file = args.output / "adapter_config.json"
        config_file.write_text(json.dumps({
            "model": str(args.model),
            "fine_tune_type": name,
            "num_layers": -1,
            "lora_parameters": lora_parameters,
        }, indent=2) + "\n", encoding="utf-8")
        adapter_file = args.output / "adapters.safetensors"

    def completion_loss(model, batch, bounds):
        # MLX-LM's mask uses an inclusive last token index. The batch passes a length.
        return default_loss(model, batch, bounds - mx.array([0, 1]))

    print_trainable_parameters(model)
    train(
        model=model, optimizer=Adam(learning_rate=args.learning_rate),
        train_dataset=dataset, loss=completion_loss,
        args=TrainingArgs(
            iters=args.iters, batch_size=args.batch_size, max_seq_length=args.max_seq_length,
            adapter_file=adapter_file, steps_per_save=args.iters + 1,
        ),
    )
    if full:
        # Release the temporary complete weights before allocating disk space for the model.
        adapter_file.unlink()
        save(args.output, args.model, model, tokenizer, config)


def check_runtime():
    require(platform.system() == "Darwin" and platform.machine() == "arm64",
            "Training requires Apple Silicon macOS and native arm64 Python. Use --dry-run to inspect the plan.")
    try:
        installed_version = version("mlx-lm")
    except PackageNotFoundError:
        installed_version = None
    require(installed_version == MLX_LM_VERSION,
            f"Install MLX-LM {MLX_LM_VERSION} using requirements-mlx.txt in this Python environment")


def run_training(plan, rows):
    check_runtime()
    offline = dict(os.environ, HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_DATASETS_OFFLINE="1")
    with new_directory(plan["output"]) as output:
        work = output / ".work"
        work.mkdir()
        with (work / "train.jsonl").open("w", encoding="utf-8") as handle:
            for row in chat_rows(rows):
                handle.write(json.dumps(row, ensure_ascii=True) + "\n")
        for command in plan["commands"]:
            subprocess.run(command, env=offline, check=True)
        if plan["adapter"]:
            adapter = Path(plan["adapter"])
            require((adapter / "adapter_config.json").is_file()
                    and (adapter / "adapters.safetensors").is_file(), "MLX-LM did not save an adapter")
        if plan["standalone"]:
            model_checkpoint(Path(plan["standalone"]))
        shutil.rmtree(work)


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    worker = bool(argv and argv[0] == "_train")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model", type=Path, required=True, help="Local model directory")
    parser.add_argument("--method", choices=METHODS, required=True)
    parser.add_argument("--examples", type=Path, required=True, help="Reviewed JSONL data")
    parser.add_argument("--output", type=Path, required=True, help="New results directory")
    training_options(parser)
    if not worker:
        parser.add_argument("--standalone", action="store_true", help="Also save a fused local model")
        parser.add_argument("--dry-run", action="store_true", help="Validate files and print the plan")
    args = parser.parse_args(argv[1:] if worker else argv)
    try:
        if worker:
            train_worker(args)
            return 0
        plan, rows = make_plan(args)
        if not args.dry_run:
            run_training(plan, rows)
            plan["status"] = "trained"
        print_json(plan)
    except (BridgeError, OSError, subprocess.CalledProcessError, UnicodeError, json.JSONDecodeError) as exc:
        print(f"MLX training: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
