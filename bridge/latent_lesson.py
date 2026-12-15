"""Validate a pair lesson or explicitly train and score a local GPT-2 model."""
import argparse
import hashlib
import json
from pathlib import Path
import random
import sys

from bridge_common import new_directory, read_json, require
from pair_lab import check_split, parse, read_pairs

SCHEMA = "distill-pets.latent-gpt2.v1"
SLOTS = 4
LABELS = ("no", "yes")


def scaffold(prompt, stage):
    if stage == 2:
        return prompt
    family, (x, y, z, w) = parse(prompt)
    first = f" {x}+{y}={x+y}."
    second = f" {x+y}-{z}={x+y-z}." if family == "balance" else f" {z}+{w}={z+w}."
    return prompt + first + (second if stage == 0 else "")


def boundary(model, ids, continuation=None):
    """Return the final latent state and any teacher-forced successor states."""
    import torch
    embed = model.get_input_embeddings()
    inputs = embed(ids)

    def forward(sequence):
        return model.transformer(inputs_embeds=sequence, use_cache=False, return_dict=True).last_hidden_state

    for _ in range(SLOTS):
        feedback = forward(inputs)[:, -1:, :]
        inputs = torch.cat((inputs, feedback), dim=1)
    start = inputs.size(1) - 1
    if continuation is not None:
        inputs = torch.cat((inputs, embed(continuation)), dim=1)
    return forward(inputs)[:, start:, :]


def experiment(args, train, test, plan, source):
    import torch
    from torch import nn
    from safetensors.torch import load_file, save_file
    from transformers import GPT2TokenizerFast
    from bridge_training import choose_device, load_config, load_model, require_floating_weights

    device = choose_device(args.device)
    torch.manual_seed(42)
    config = load_config(source)
    require(config.model_type == "gpt2", "Expected GPT-2.")
    require_floating_weights(source)
    tokenizer = GPT2TokenizerFast.from_pretrained(source, local_files_only=True)
    model = load_model(source, config, device, full_weights=True)
    width = config.n_embd
    head = nn.Sequential(nn.Linear(width, width), nn.GELU(), nn.Linear(width, 2)).to(device)

    def encode(text):
        ids = tokenizer.encode(text, add_special_tokens=False)
        require(ids and min(ids) >= 0 and max(ids) < config.vocab_size, "Invalid token IDs.")
        return ids

    targets = [encode(" " + label) for label in LABELS]
    require(targets[0] != targets[1], "Tokenizer collapses answers.")

    def tensor(ids):
        return torch.tensor([ids], dtype=torch.long, device=device)

    def prefix(side, stage):
        ids = encode(scaffold(side["prompt"], stage) + "\nAnswer:")
        require(len(ids) + SLOTS + max(map(len, targets)) - 1 <= config.n_positions,
                "Sequence exceeds context. Use a longer-context GPT-2 checkpoint.")
        return tensor(ids)

    @torch.no_grad()
    def score():
        model.eval()
        head.eval()
        correct = both = flips = 0
        for pair in test:
            guesses = []
            hits = 0
            for key in ("a", "b"):
                side = pair[key]
                logits = head(boundary(model, prefix(side, 2))[:, 0])
                require(torch.isfinite(logits).all(), "Non-finite readout.")
                guesses.append(LABELS[logits.argmax().item()])
                hits += guesses[-1] == side["label"]
            correct += hits
            both += hits == 2
            flips += guesses[0] != guesses[1]
        n = len(test)
        return dict(pairs=n, accuracy=correct/(2*n), both_right=both/n, flip_rate=flips/n)

    if args.evaluate:
        head.load_state_dict(load_file(source / "readout.safetensors"))
        return dict(mode="evaluate", after=score())

    rng = random.Random(42)
    examples = [pair[key] for pair in train for key in ("a", "b")]
    with new_directory(args.out) as dest:
        report = dict(plan, mode="train", before=score(), stage_loss=[])
        model.train()
        head.train()
        params = list(model.parameters()) + list(head.parameters())
        for stage in range(3):
            optimizer = torch.optim.AdamW(params, lr=3e-5)
            rng.shuffle(examples)
            total = 0.
            for side in examples:
                optimizer.zero_grad(set_to_none=True)
                label = LABELS.index(side["label"])
                answer = tensor(targets[label])
                states = boundary(model, prefix(side, stage), answer[:, :-1])
                logits = model.get_output_embeddings()(states)
                lm_loss = nn.functional.cross_entropy(logits[0], answer[0])
                binary_loss = nn.functional.cross_entropy(head(states[:, 0]), tensor([label])[0])
                loss = lm_loss + binary_loss
                require(torch.isfinite(loss), "Non-finite loss.")
                loss.backward()
                nn.utils.clip_grad_norm_(params, 1., error_if_nonfinite=True)
                optimizer.step()
                total += loss.item()
            report["stage_loss"].append(total / len(examples))
        report["after"] = score()
        model.save_pretrained(dest, safe_serialization=True)
        tokenizer.save_pretrained(dest)
        save_file(head.cpu().state_dict(), dest / "readout.safetensors")
        (dest / "lesson.json").write_text(json.dumps(report, indent=2, allow_nan=False), encoding="utf8")
        return report


def run(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, required=True)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--train", action="store_true")
    mode.add_argument("--evaluate", type=Path)
    parser.add_argument("--model", type=Path)
    parser.add_argument("--out", type=Path)
    parser.add_argument("--device", choices=("cpu", "cuda", "mps"), default="cpu")
    args = parser.parse_args(argv)
    if args.train:
        require(args.model and args.out, "Training requires --model and --out.")
    else:
        require(not (args.model or args.out), "Use --train with --model and --out.")
    train, test = [read_pairs(args.data / f"{name}-pairs.jsonl") for name in ("train", "heldout")]
    check_split(train, test)
    digest = hashlib.sha256(json.dumps([train, test], sort_keys=True).encode()).hexdigest()
    plan = dict(schema=SCHEMA, split=digest, train_pairs=len(train), test_pairs=len(test),
                slots=SLOTS, hints=[2, 1, 0], updates=6 * len(train))
    if not args.train and not args.evaluate:
        return dict(plan, mode="dry-run")
    source = (args.model or args.evaluate).expanduser().resolve(strict=True)
    require(source.is_dir() and (source / "config.json").is_file()
            and any(source.glob("model*.safetensors")) and not (source / "adapter_config.json").exists(),
            "Expected a local full GPT-2 safetensors directory.")
    if args.evaluate:
        metadata = read_json(source / "lesson.json")
        require(isinstance(metadata, dict) and metadata.get("schema") == SCHEMA
                and metadata.get("split") == digest, "Checkpoint or split mismatch.")
    return experiment(args, train, test, plan, source)


if __name__ == "__main__":
    try:
        print(json.dumps(run(), indent=2, allow_nan=False))
    except (ImportError, ValueError, OSError, RuntimeError, RecursionError) as exc:
        sys.exit(f"Error: {exc}")
