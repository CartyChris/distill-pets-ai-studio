"""CPU arithmetic for compatible unquantized safetensors checkpoints."""

from contextlib import ExitStack
import hashlib
import math
from pathlib import Path
import re
import tempfile

from safetensors import SafetensorError, safe_open
from safetensors.torch import save_file
import torch

from bridge_common import BridgeError, copy_new_file, read_json, require


TOKENIZER_FILES = ("tokenizer.json", "tokenizer.model", "spiece.model", "vocab.json", "vocab.txt",
                   "merges.txt", "added_tokens.json", "special_tokens_map.json", "tekken.json")


def compatible_config(path):
    config = read_json(path)
    require(isinstance(config, dict) and isinstance(config.get("model_type"), str),
            f"{path} needs an explicit model_type")
    require(not config.get("quantization_config"), f"{path} describes a quantized checkpoint")
    ignored = {"_name_or_path", "transformers_version", "torch_dtype", "dtype"}
    return {key: value for key, value in config.items() if key not in ignored}


def tokenizer_inventory(config):
    directory = Path(config).parent
    assets = {}
    for name in TOKENIZER_FILES:
        file = directory / name
        if file.is_file():
            assets[name] = hashlib.sha256(file.read_bytes()).hexdigest()
    return assets


def edit_weights(args):
    require(math.isfinite(args.scale), "scale must be finite")
    base, source, output = map(Path, (args.base, args.source, args.output))
    require(bool(args.anchor) == bool(args.anchor_config), "Provide anchor and anchor-config together")
    checkpoint_paths = [base, source]
    configs = [args.base_config, args.source_config]
    if args.anchor:
        checkpoint_paths.append(Path(args.anchor))
        configs.append(args.anchor_config)
    require(all(path.suffix == ".safetensors" for path in checkpoint_paths + [output]),
            "Inputs and output must be .safetensors files")
    require(not any(re.search(r"-\d+-of-\d+\.safetensors$", path.name) for path in checkpoint_paths),
            "Use full single-file checkpoints")
    require(not output.exists(), f"{output} already exists. Choose a new output file")
    baseline = compatible_config(configs[0])
    require(all(compatible_config(path) == baseline for path in configs[1:]),
            "Model configurations differ")
    inventories = [assets for config in configs if (assets := tokenizer_inventory(config))]
    require(not inventories or all(assets == inventories[0] for assets in inventories),
            "Tokenizer assets differ between checkpoints")
    formula = "base + scale * (source - anchor)" if args.anchor else "base + scale * (source - base)"
    try:
        with ExitStack() as stack:
            checkpoints = [stack.enter_context(safe_open(path, framework="pt", device="cpu"))
                           for path in checkpoint_paths]
            keys = set(checkpoints[0].keys())
            require(keys and all(set(checkpoint.keys()) == keys for checkpoint in checkpoints[1:]),
                    "Tensor inventories differ or are empty")
            tensors = {}
            for key in sorted(keys):
                base_tensor, source_tensor, *anchor_tensor = [checkpoint.get_tensor(key) for checkpoint in checkpoints]
                other = anchor_tensor[0] if anchor_tensor else base_tensor
                require(all(tensor.shape == base_tensor.shape and tensor.dtype == base_tensor.dtype
                            for tensor in (source_tensor, other)), f"{key}: shape or dtype differs")
                if base_tensor.dtype in (torch.float16, torch.bfloat16, torch.float32, torch.float64):
                    require(all(torch.isfinite(tensor).all().item() for tensor in (base_tensor, source_tensor, other)),
                            f"{key}: checkpoint contains nonfinite values")
                    if args.scale == 0:
                        result = base_tensor.clone()
                    elif args.scale == 1 and not args.anchor:
                        result = source_tensor.clone()
                    else:
                        compute_dtype = torch.float64 if base_tensor.dtype == torch.float64 else torch.float32
                        delta = source_tensor.to(compute_dtype) - other.to(compute_dtype)
                        result = (base_tensor.to(compute_dtype) + args.scale * delta).to(base_tensor.dtype)
                    require(torch.isfinite(result).all().item(), f"{key}: result overflowed")
                    tensors[key] = result
                else:
                    require(base_tensor.dtype in (torch.bool, torch.int16, torch.int32, torch.int64),
                            f"{key}: unsupported dtype {base_tensor.dtype}")
                    require(torch.equal(base_tensor, source_tensor) and torch.equal(base_tensor, other),
                            f"{key}: non-floating values differ")
                    tensors[key] = base_tensor.clone()
            metadata = dict(checkpoints[0].metadata() or {})
        metadata.update({"format": "pt", "distill_pets_formula": formula, "distill_pets_scale": str(args.scale)})
        output.parent.mkdir(parents=True, exist_ok=True)
        with tempfile.TemporaryDirectory(prefix="distill-weights-", dir=output.parent) as directory:
            staged = Path(directory) / "weights.safetensors"
            save_file(tensors, staged, metadata=metadata)
            copy_new_file(staged, output)
    except SafetensorError as exc:
        raise BridgeError(f"Invalid safetensors checkpoint: {exc}") from exc
    return {"output": str(output), "tensors": len(tensors), "formula": formula, "scale": args.scale,
            "tokenizer_assets": "matched" if len(inventories) == len(configs) else "unavailable for some checkpoints"}
