"""Local SFT and DPO for full causal language models and PEFT adapters."""

from contextlib import nullcontext
import hashlib
from importlib.util import find_spec
import json
from pathlib import Path
import re

import torch
import torch.nn.functional as F
from huggingface_hub import snapshot_download
from peft import LoraConfig, PeftModel, get_peft_model, get_peft_model_state_dict, prepare_model_for_kbit_training
from safetensors import SafetensorError, safe_open
from transformers import AutoConfig, AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig, set_seed

from bridge_common import BridgeError, new_directory, read_json, require


MODEL_FILES = (
    "config.json", "generation_config.json", "*.safetensors", "*.safetensors.index.json",
    "tokenizer*", "special_tokens_map.json", "added_tokens.json", "chat_template*",
    "chat_templates/*.jinja", "vocab.*", "merges.txt", "*.model", "tekken.json",
)
REPORT_NAME = "distill-pets-training.json"
FLOAT_WEIGHT_DTYPES = {"F64", "F32", "F16", "BF16"}


def fingerprint(root, files):
    result = hashlib.sha256()
    for file in sorted(files):
        digest = hashlib.sha256()
        with file.open("rb") as handle:
            for chunk in iter(lambda: handle.read(4 * 1024 * 1024), b""):
                digest.update(chunk)
        result.update(file.relative_to(root).as_posix().encode("utf-8"))
        result.update(b"\0")
        result.update(digest.digest())
    return result.hexdigest()


def verified_model_path(name, revision):
    model = Path(name).expanduser()
    if not model.is_dir():
        require(revision and re.fullmatch(r"[a-fA-F0-9]{40}", revision),
                "Use a local model directory or a Hugging Face model ID with its full --revision commit hash")
        model = Path(snapshot_download(repo_id=name, revision=revision, allow_patterns=MODEL_FILES))
    require((model / "config.json").is_file() and any(model.glob("*.safetensors")),
            f"{model} needs config.json and full safetensors model weights")
    require(not (model / "adapter_config.json").exists(), "Use a full base model directory")
    files = {file for pattern in MODEL_FILES for file in model.glob(pattern) if file.is_file()}
    return model, fingerprint(model, files)


def load_config(model):
    config = AutoConfig.from_pretrained(model, trust_remote_code=False, local_files_only=True)
    require(not config.is_encoder_decoder, "Choose a causal language model")
    require(not getattr(config, "quantization_config", None), "Training and merge require unquantized model weights")
    return config


def require_floating_weights(path):
    try:
        for file in sorted(path.glob("*.safetensors")):
            with safe_open(file, framework="pt", device="cpu") as tensors:
                for key in tensors.keys():
                    if key.endswith(".weight"):
                        require(tensors.get_slice(key).get_dtype() in FLOAT_WEIGHT_DTYPES,
                                f"{file.name}: {key} needs an unquantized floating-point weight")
    except SafetensorError as exc:
        raise BridgeError(f"Invalid base safetensors: {exc}") from exc


def load_model(path, config, device, *, full_weights=False, quantization=None):
    bf16 = device == "cuda" and torch.cuda.is_bf16_supported()
    dtype = torch.bfloat16 if bf16 and not full_weights else torch.float32
    options = {}
    if quantization is not None:
        dtype = quantization.bnb_4bit_compute_dtype
        options = {"quantization_config": quantization, "device_map": {"": torch.cuda.current_device()}}
    try:
        model, info = AutoModelForCausalLM.from_pretrained(
            path, config=config, dtype=dtype, output_loading_info=True,
            trust_remote_code=False, local_files_only=True, use_safetensors=True, **options,
        )
    except SafetensorError as exc:
        raise BridgeError(f"Invalid base safetensors: {exc}") from exc
    issues = [key for key in ("missing_keys", "unexpected_keys", "mismatched_keys", "error_msgs") if info.get(key)]
    require(not issues, "Checkpoint did not load exactly: " + ", ".join(f"{key}={info[key][:5]}" for key in issues))
    if quantization is not None:
        require(getattr(model, "is_loaded_in_4bit", False), "bitsandbytes did not load the model in 4-bit")
        return model
    return model.to(device)


def choose_device(requested):
    available = {"cpu": True, "cuda": torch.cuda.is_available(), "mps": torch.backends.mps.is_available()}
    if requested == "auto":
        return next(device for device in ("cuda", "mps", "cpu") if available[device])
    require(available[requested], f"{requested} is unavailable in this PyTorch build or on this system")
    return requested


def qlora_config():
    require(find_spec("bitsandbytes") is not None,
            "QLoRA requires bitsandbytes. Install bitsandbytes==0.48.2 in the CUDA PyTorch environment")
    require(torch.cuda.get_device_capability()[0] >= 6, "QLoRA requires a GPU with CUDA compute capability 6.0 or newer")
    compute_dtype = torch.bfloat16 if torch.cuda.is_bf16_supported(including_emulation=False) else torch.float16
    return BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_use_double_quant=True,
                              bnb_4bit_compute_dtype=compute_dtype)


def encode_example(tokenizer, row, label, max_length, method):
    messages = []
    if "system" in row:
        messages.append({"role": "system", "content": row["system"]})
    messages.append({"role": "user", "content": row["prompt"]})
    prefix = tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
    require(isinstance(prefix, str) and prefix.strip(), f"{label}: chat template returned an empty prompt")
    completions = ("response", "rejected") if method == "dpo" else ("response",)
    sequences = []
    for key in completions:
        completed = tokenizer.apply_chat_template(
            messages + [{"role": "assistant", "content": row[key]}], tokenize=False, add_generation_prompt=False)
        require(completed.startswith(prefix), f"{label}: chat template changes the prompt when the answer is added")
        tokenized = tokenizer(completed, add_special_tokens=False, return_offsets_mapping=True)
        ids = tokenized["input_ids"]
        require(len(ids) <= max_length, f"{label}: {key} needs {len(ids)} tokens, limit is {max_length}")
        boundary = next((index for index, (_, end) in enumerate(tokenized["offset_mapping"]) if end > len(prefix)), len(ids))
        require(0 < boundary < len(ids), f"{label}: no trainable {key} tokens")
        require(tokenized["offset_mapping"][boundary][0] >= len(prefix.rstrip()),
                f"{label}: a completion token overlaps non-whitespace prompt text")
        sequences.append((torch.tensor(ids, dtype=torch.long), boundary))
    if method == "dpo":
        require(not torch.equal(sequences[0][0], sequences[1][0]), f"{label}: preference answers tokenize identically")
        chosen, rejected = sequences
        require(torch.equal(chosen[0][:chosen[1]], rejected[0][:rejected[1]]),
                f"{label}: preference answers have different tokenized prefixes")
    return sequences


def completion_logps(model, sequence, device):
    ids, boundary = sequence
    ids = ids.unsqueeze(0).to(device)
    logits = model(input_ids=ids, use_cache=False).logits[0, boundary - 1:-1].float()
    labels = ids[0, boundary:]
    return F.log_softmax(logits, dim=-1).gather(1, labels.unsqueeze(-1)).squeeze(-1)


def reference_scores(model, examples, device, *, full_weights=False):
    model.eval()
    reference = nullcontext() if full_weights else model.disable_adapter()
    with reference, torch.no_grad():
        scores = [(completion_logps(model, chosen, device).sum() -
                   completion_logps(model, rejected, device).sum()).item() for chosen, rejected in examples]
    return scores


def example_loss(model, example, reference, args, device):
    chosen = completion_logps(model, example[0], device)
    if args.method == "sft":
        return -chosen.mean()
    rejected = completion_logps(model, example[1], device)
    return -F.logsigmoid(args.beta * (chosen.sum() - rejected.sum() - reference))


def train_model(args, rows, validation, plan):
    output = Path(args.output).expanduser()
    full_weights = args.adapter == "full"
    quantized_base = args.adapter == "qlora"
    set_seed(args.seed)
    if quantized_base:
        require(torch.cuda.is_available(), "QLoRA requires CUDA with an NVIDIA GPU and a CUDA PyTorch build")
    device = choose_device("cuda" if quantized_base else args.device)
    quantization = qlora_config() if quantized_base else None
    base, base_hash = verified_model_path(args.model, args.revision)
    config = load_config(base)
    if full_weights or quantized_base:
        require_floating_weights(base)
    model_limit = getattr(config, "max_position_embeddings", None)
    max_length = min(args.max_length, model_limit) if isinstance(model_limit, int) and model_limit > 0 else args.max_length
    tokenizer = AutoTokenizer.from_pretrained(base, trust_remote_code=False, local_files_only=True, use_fast=True)
    require(tokenizer.is_fast and tokenizer.chat_template, "Choose a model with a fast tokenizer and a chat template")
    max_length = min(max_length, tokenizer.model_max_length)
    examples = [encode_example(tokenizer, row, f"Training row {index}", max_length, args.method)
                for index, row in enumerate(rows, start=1)]
    held_out = [encode_example(tokenizer, row, f"Validation row {index}", max_length, args.method)
                for index, row in enumerate(validation, start=1)]
    model = load_model(base, config, device, full_weights=full_weights, quantization=quantization)
    if full_weights:
        model.requires_grad_(True)
    else:
        if quantized_base:
            model = prepare_model_for_kbit_training(model, gradient_checkpointing_kwargs={"use_reentrant": False})
        model = get_peft_model(model, LoraConfig(
            r=args.rank, lora_alpha=2 * args.rank, lora_dropout=0, bias="none", task_type="CAUSAL_LM",
            target_modules="all-linear", use_rslora=args.adapter == "rslora", use_dora=args.adapter == "dora",
        ))
    if args.method == "dpo":
        references = reference_scores(model, examples, device, full_weights=full_weights)
        heldout_refs = reference_scores(model, held_out, device, full_weights=full_weights)
        # The same deterministic forward mode is used for the reference and policy.
        model.eval()
    else:
        references = [None] * len(examples)
        heldout_refs = [None] * len(held_out)
        model.train()
    trainable = [parameter for parameter in model.parameters() if parameter.requires_grad]
    optimizer = torch.optim.AdamW(trainable, lr=args.learning_rate)
    shuffle = torch.Generator().manual_seed(args.seed)
    steps = 0
    epoch_losses = []
    for _ in range(args.epochs):
        order = torch.randperm(len(examples), generator=shuffle).tolist()
        total = 0.0
        for start in range(0, len(order), args.accumulate):
            batch = order[start:start + args.accumulate]
            optimizer.zero_grad(set_to_none=True)
            for index in batch:
                loss = example_loss(model, examples[index], references[index], args, device)
                require(torch.isfinite(loss).item(), "Nonfinite training loss")
                total += loss.item()
                (loss / len(batch)).backward()
            torch.nn.utils.clip_grad_norm_(trainable, 1.0, error_if_nonfinite=True)
            optimizer.step()
            steps += 1
        epoch_losses.append(total / len(examples))
    if held_out:
        model.eval()
        with torch.no_grad():
            losses = [example_loss(model, example, reference, args, device).item()
                      for example, reference in zip(held_out, heldout_refs)]
        plan["validation_loss"] = sum(losses) / len(losses)
        require(torch.isfinite(torch.tensor(losses)).all().item(), "Nonfinite validation loss")
    weights = trainable if full_weights else get_peft_model_state_dict(model).values()
    with torch.no_grad():
        require(all(torch.isfinite(tensor).all().item() for tensor in weights), "Nonfinite trained weights")
    plan.update(status="complete", device=device, effective_max_length=max_length, optimizer_steps=steps,
                epoch_losses=epoch_losses, base_sha256=base_hash,
                trainable_parameters=sum(parameter.numel() for parameter in trainable))
    if quantized_base:
        plan["quantization_compute_dtype"] = str(quantization.bnb_4bit_compute_dtype).removeprefix("torch.")
    with new_directory(output):
        model.save_pretrained(output, safe_serialization=True)
        tokenizer.save_pretrained(output)
        if not full_weights:
            adapter_files = [output / name for name in ("adapter_config.json", "adapter_model.safetensors")]
            plan["adapter_sha256"] = fingerprint(output, adapter_files)
        (output / REPORT_NAME).write_text(json.dumps(plan, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    return plan


def merge_adapter(args):
    output = Path(args.output).expanduser()
    require(not (output.exists() or output.is_symlink()), f"{output} already exists. Choose a new output directory")
    adapter = Path(args.adapter).expanduser().resolve()
    report = read_json(adapter / REPORT_NAME)
    require(isinstance(report, dict) and report.get("status") == "complete", "Adapter training did not complete")
    require(report.get("artifact") != "standalone", "A standalone checkpoint is ready to use without merge")
    adapter_weights = adapter / "adapter_model.safetensors"
    adapter_config = adapter / "adapter_config.json"
    require(fingerprint(adapter, [adapter_config, adapter_weights]) == report.get("adapter_sha256"),
            "Adapter files do not match their training report")
    require(read_json(adapter_config).get("peft_type") == "LORA", "Choose a bridge LoRA-family adapter")
    base, base_hash = verified_model_path(args.base, report.get("revision"))
    require(base_hash == report.get("base_sha256"), "Base files do not match the checkpoint used to train this adapter")
    tokenizer = AutoTokenizer.from_pretrained(base, trust_remote_code=False, local_files_only=True)
    base_model = load_model(base, load_config(base), "cpu")
    try:
        model = PeftModel.from_pretrained(base_model, adapter, local_files_only=True, use_safetensors=True)
    except SafetensorError as exc:
        raise BridgeError(f"Invalid adapter safetensors: {exc}") from exc
    merged = model.merge_and_unload(safe_merge=True)
    with new_directory(output):
        merged.save_pretrained(output, safe_serialization=True)
        tokenizer.save_pretrained(output)
    return {"output": str(output), "base_sha256": base_hash, "adapter_sha256": report["adapter_sha256"]}
