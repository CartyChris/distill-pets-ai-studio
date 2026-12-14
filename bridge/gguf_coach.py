#!/usr/bin/env python3
"""Compare system prompts using one local GGUF and labeled JSONL."""

import argparse
from collections import Counter
from decimal import Decimal, InvalidOperation
import hashlib
import json
from pathlib import Path
import re
from statistics import mean, median
import sys
from tempfile import TemporaryDirectory
from time import perf_counter
import unicodedata

from bridge import check_gguf, print_json, prompt_key, read_examples
from bridge_common import copy_new_file, read_bytes, require


NUMBER = re.compile(r"(?<!\w)[+-]?(?:[0-9]{1,3}(?:,[0-9]{3})+(?:\.[0-9]+)?|"
                    r"[0-9]+(?:\.[0-9]+)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?(?!\w)")


def load_llama():
    import llama_cpp
    return llama_cpp.Llama, llama_cpp.__version__


def digest_file(path):
    digest = hashlib.sha256()
    with path.open("rb") as source:
        for block in iter(lambda: source.read(4 * 1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def read_system(path):
    content = read_bytes(path).decode("utf-8-sig")
    require(content.strip(), f"{path} has an empty system prompt")
    return content


def system_digest(content):
    return hashlib.sha256(content.encode("utf-8")).hexdigest() if content is not None else None


def unique_prompts(rows, label):
    keys = set()
    for row in rows:
        key = prompt_key(row["prompt"])
        require(key not in keys, f"Duplicate normalized prompt in {label} dataset")
        keys.add(key)
    return keys


def numbers(text):
    values = []
    for match in NUMBER.finditer(unicodedata.normalize("NFKC", text).replace("−", "-")):
        try:
            values.append(Decimal(match.group().replace(",", "")))
        except InvalidOperation:
            values.append(match.group())
    return values


def score(reply, reference, complete=True):
    expected_numbers = numbers(reference)
    actual_terms = Counter(re.findall(r"\w+", prompt_key(reply)))
    expected_terms = Counter(re.findall(r"\w+", prompt_key(reference)))
    terms = sum(actual_terms.values()) + sum(expected_terms.values())
    overlap = sum((actual_terms & expected_terms).values())
    actual = " ".join(unicodedata.normalize("NFKC", reply).split())
    expected = " ".join(unicodedata.normalize("NFKC", reference).split())
    return {
        "exact_match": complete and actual == expected,
        "numerical_match": complete and numbers(reply) == expected_numbers if expected_numbers else None,
        "lexical_f1": 2 * overlap / terms if complete and terms else 0.0,
    }


def run_case(model, system, row, settings):
    messages = [{"role": "system", "content": system}] if system is not None else []
    messages.append({"role": "user", "content": row["prompt"]})
    model.reset()
    start = perf_counter()
    try:
        result = model.create_chat_completion(messages=messages, max_tokens=settings["max_tokens"],
                                              temperature=0.0, seed=settings["seed"])
    except ValueError as exc:
        latency_ms = (perf_counter() - start) * 1000
        if not re.fullmatch(r"Requested tokens \([0-9]+\) exceed context window of [0-9]+", str(exc)):
            raise
        reply, status, usage = "", "prompt_overflow", {}
    else:
        latency_ms = (perf_counter() - start) * 1000
        choice = result["choices"][0]
        reply = choice["message"]["content"]
        require(isinstance(reply, str), "GGUF completion did not contain text")
        usage = result.get("usage", {})
        if choice["finish_reason"] == "length":
            status = "length_limited"
        elif choice["finish_reason"] != "stop" or not reply.strip():
            status = "unfinished"
        else:
            status = "completed"
    return {**score(reply, row["response"], status == "completed"), "status": status,
            "latency_ms": latency_ms,
            "prompt_tokens": usage.get("prompt_tokens"), "completion_tokens": usage.get("completion_tokens")}


def summarize(cases):
    latency = [case["latency_ms"] for case in cases if case["status"] != "prompt_overflow"]
    numeric = [case["numerical_match"] for case in cases if case["numerical_match"] is not None]
    statuses = Counter(case["status"] for case in cases)
    return {
        "rows": len(cases),
        **{status: statuses[status] for status in ("completed", "length_limited", "prompt_overflow", "unfinished")},
        "exact_match_rate": mean(case["exact_match"] for case in cases),
        "numerical_rows": len(numeric),
        "numerical_match_rate": mean(numeric) if numeric else None,
        "lexical_f1": mean(case["lexical_f1"] for case in cases),
        "mean_latency_ms": round(mean(latency), 3) if latency else None,
        "median_latency_ms": round(median(latency), 3) if latency else None,
    }


def evaluate(model, rows, systems, settings):
    cases = [[] for _ in systems]
    for index, row in enumerate(rows):
        # Rotate the per-row order so the same prompt does not always run first.
        for offset in range(len(systems)):
            variant = (index + offset) % len(systems)
            cases[variant].append(run_case(model, systems[variant], row, settings))
    return cases


def compare(original, candidate):
    exact_pairs = Counter((left["exact_match"], right["exact_match"]) for left, right in zip(original, candidate))
    baseline = summarize(original)
    variant = summarize(candidate)
    comparable = ("exact_match_rate", "numerical_match_rate", "lexical_f1", "median_latency_ms")
    return {
        "original": baseline,
        "candidate": variant,
        "candidate_minus_original": {metric: round(variant[metric] - baseline[metric], 6)
                                     for metric in comparable if None not in (variant[metric], baseline[metric])},
        "exact_pairs": {
            "candidate_only": exact_pairs[False, True], "original_only": exact_pairs[True, False],
            "both": exact_pairs[True, True], "neither": exact_pairs[False, False],
        },
    }


def selection_key(summary):
    return (summary["completed"], summary["exact_match_rate"],
            summary["numerical_match_rate"] or 0.0, summary["lexical_f1"])


def publish(report, output, saved_prompt, prompt):
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix="distill-gguf-report-", dir=output.parent) as directory:
        staged_report = Path(directory) / "report.json"
        staged_report.write_text(json.dumps(report, indent=2, ensure_ascii=False, allow_nan=False) + "\n", encoding="utf-8")
        if saved_prompt is None:
            copy_new_file(staged_report, output)
            return
        staged_prompt = Path(directory) / "prompt.txt"
        staged_prompt.write_bytes(prompt.encode("utf-8"))
        saved_prompt.parent.mkdir(parents=True, exist_ok=True)
        copy_new_file(staged_prompt, saved_prompt)
        try:
            copy_new_file(staged_report, output)
        except BaseException:
            saved_prompt.unlink()
            raise


def run(args):
    require(1 <= args.max_tokens < args.context <= 65536, "Use max-tokens below context, up to 65536")
    require(args.threads > 0 and args.gpu_layers >= -1 and 0 <= args.seed < 2**32,
            "Use positive threads, GPU layers of -1 or higher, and a 32-bit unsigned seed")
    saved_prompt = None
    if args.command == "coach":
        saved_prompt = args.saved_prompt or args.output.with_suffix(".prompt.txt")
    if saved_prompt is not None:
        require(saved_prompt.resolve() != args.output.resolve(), "Choose distinct prompt and report outputs")
    for target in (args.output, saved_prompt):
        require(target is None or not (target.exists() or target.is_symlink()), "Choose a new output file")

    check_gguf(args.model)
    original = read_system(args.original_prompt_file) if args.original_prompt_file else None
    candidates = [read_system(path) for path in [args.prompt_file, *args.candidate]]
    systems = [original, *candidates]
    system_keys = [prompt_key(system) for system in systems if system is not None]
    require(len(set(system_keys)) == len(system_keys), "Original and candidate system prompts must differ")

    dev_rows, dev_digest = read_examples(args.examples)
    held_rows, held_digest = read_examples(args.held_out)
    require(dev_rows and held_rows, "Development and held-out datasets must both contain examples")
    dev_keys = unique_prompts(dev_rows, "development")
    held_keys = unique_prompts(held_rows, "held-out")
    require(not (dev_keys & held_keys), "Development and held-out prompts overlap after normalization")
    for key in system_keys:
        require(not any(re.search(r"(?<!\w)" + re.escape(held) + r"(?!\w)", key) for held in held_keys),
                "A system prompt contains a held-out prompt")

    settings = {name: getattr(args, name) for name in ("context", "max_tokens", "threads", "gpu_layers", "seed", "chat_format")}
    settings["temperature"] = 0.0
    report = {
        "schema_version": 1, "command": args.command, "status": "dry_run", "promotion": "manual_review",
        "model": {"file": str(args.model), "bytes": args.model.stat().st_size},
        "settings": settings, "saved_prompt": None,
        "original_prompt_sha256": system_digest(original),
        "candidate_prompt_sha256": [system_digest(system) for system in candidates],
        "datasets": {"development": {"rows": len(dev_rows), "sha256": dev_digest},
                     "held_out": {"rows": len(held_rows), "sha256": held_digest}},
    }
    if args.dry_run:
        publish(report, args.output, None, None)
        print_json(report)
        return

    llama_class, version = load_llama()
    report["model"]["sha256"] = digest_file(args.model)
    report["llama_cpp_python_version"] = version
    model = llama_class(model_path=str(args.model), n_ctx=args.context, n_gpu_layers=args.gpu_layers,
                        n_threads=args.threads, chat_format=args.chat_format, verbose=False)
    try:
        require(args.chat_format or model.metadata.get("tokenizer.chat_template"),
                "GGUF has no chat template. Supply the matching --chat-format")
        dev_results = evaluate(model, dev_rows, systems, settings)
        dev_summaries = [summarize(cases) for cases in dev_results[1:]]
        selected = max(range(len(candidates)), key=lambda index: selection_key(dev_summaries[index]))
        held_results = evaluate(model, held_rows, [original, candidates[selected]], settings)
    finally:
        model.close()

    development = compare(dev_results[0], dev_results[selected + 1])
    development["candidates"] = [{"prompt_sha256": system_digest(system), **summary}
                                 for system, summary in zip(candidates, dev_summaries)]
    development["cases"] = [{"row": index, "original": baseline, "candidate": variant}
                            for index, (baseline, variant) in enumerate(zip(dev_results[0], dev_results[selected + 1]), 1)]
    report["development"] = development
    report["held_out"] = compare(*held_results)
    report["selected_candidate"] = selected + 1
    report["selected_prompt_sha256"] = system_digest(candidates[selected])
    report["status"] = "complete" if all(
        summary["rows"] == summary["completed"]
        for phase in (development, report["held_out"])
        for summary in (phase["original"], phase["candidate"])
    ) else "incomplete"
    report["saved_prompt"] = str(saved_prompt) if saved_prompt is not None else None
    publish(report, args.output, saved_prompt, candidates[selected])
    print_json({"status": report["status"], "report": str(args.output), "saved_prompt": report["saved_prompt"]})


def build_parser():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_subparsers(dest="command", required=True)
    for mode, description in (("coach", "Select on development and save the tested prompt"),
                              ("benchmark", "Compare one fixed candidate with the original")):
        command = modes.add_parser(mode, help=description)
        command.add_argument("--model", type=Path, required=True, help="Local GGUF file")
        command.add_argument("--examples", type=Path, required=True, help="Reviewed development JSONL")
        command.add_argument("--held-out", type=Path, required=True, help="Separate labeled held-out JSONL")
        command.add_argument("--prompt-file", type=Path, required=True, help="First candidate system prompt")
        command.add_argument("--original-prompt-file", type=Path, help="Original system prompt, if any")
        command.add_argument("--output", type=Path, required=True, help="New JSON report path")
        command.add_argument("--dry-run", action="store_true", help="Validate inputs and save a plan without loading weights")
        command.add_argument("--context", type=int, default=2048)
        command.add_argument("--max-tokens", type=int, default=128)
        command.add_argument("--threads", type=int, default=2)
        command.add_argument("--gpu-layers", type=int, default=0)
        command.add_argument("--seed", type=int, default=42)
        command.add_argument("--chat-format", help="Explicit llama-cpp-python chat format override")
        if mode == "coach":
            command.add_argument("--saved-prompt", type=Path, help="New UTF-8 path for the selected system prompt")
            command.add_argument("--candidate", action="append", type=Path, default=[], help="Additional candidate prompt file")
        else:
            command.set_defaults(candidate=[], saved_prompt=None)
    return parser


def main(argv=None):
    args = build_parser().parse_args(argv)
    try:
        run(args)
    except KeyboardInterrupt:
        print("Interrupted", file=sys.stderr)
        return 130
    except (OSError, ValueError, RuntimeError, ImportError, KeyError, IndexError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
