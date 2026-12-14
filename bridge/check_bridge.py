"""Run CLI checks with the standard library. Add --ml for tiny CPU model tests."""

import argparse
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
import json
import math
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from threading import Thread
from http.server import BaseHTTPRequestHandler, HTTPServer
from unittest.mock import patch


BRIDGE = Path(__file__).with_name("bridge.py")
ENV = {**os.environ, "HF_HUB_OFFLINE": "1", "OMP_NUM_THREADS": "1", "MKL_NUM_THREADS": "1"}


def run(*args, failure=None):
    result = subprocess.run([sys.executable, str(BRIDGE), *map(str, args)], env=ENV,
                            capture_output=True, text=True, encoding="utf-8", timeout=120)
    if failure:
        assert result.returncode and failure in result.stderr, (result.stdout, result.stderr)
    else:
        assert result.returncode == 0, (result.stdout, result.stderr)
    return result.stdout


def run_here(*args, failure=None):
    from bridge import main

    stdout, stderr = StringIO(), StringIO()
    with patch.object(sys, "argv", [str(BRIDGE), *map(str, args)]), redirect_stdout(stdout), redirect_stderr(stderr):
        result = main()
    if failure:
        assert result and failure in stderr.getvalue(), (stdout.getvalue(), stderr.getvalue())
    else:
        assert result == 0, (stdout.getvalue(), stderr.getvalue())
    return stdout.getvalue()


def check_cli(root):
    examples = root / "examples.jsonl"
    row = {"prompt": "Which city?", "response": "Lisbon.", "rejected": "Paris."}
    examples.write_text(json.dumps(row) + "\n", encoding="utf-8")
    memory = root / "memory.json"
    memory.write_text(json.dumps({"name": "Records", "entries": [
        {"title": "Weather", "text": "Cloudy today.", "source": "fixture"},
        {"title": "Ada", "text": "Lives in Lisbon.", "source": "fixture"},
    ]}), encoding="utf-8")
    report = json.loads(run("inspect", "--examples", examples, "--memory", memory))
    assert (report["examples"], report["preference_pairs"], report["memory_entries"]) == (1, 1, 2)
    output = root / "dry"
    train = ("train", "--examples", examples, "--model", "fixture/no-download", "--output", output, "--dry-run")
    assert json.loads(run(*train, "--method", "dpo"))["status"] == "dry_run"
    full_report = json.loads(run(*train, "--adapter", "full", "--method", "dpo"))
    assert full_report["artifact"] == "standalone" and full_report["rank"] is None
    qlora_report = json.loads(run(*train, "--adapter", "qlora"))
    assert qlora_report["artifact"] == "adapter" and qlora_report["base_quantization"] == "nf4"
    run(*train, "--adapter", "full", "--rank", "8", failure="rank applies only to adapters")
    run(*train, "--adapter", "qlora", "--device", "cpu", failure="QLoRA requires CUDA")
    run(*train, "--adapter", "qlora", "--device", "mps", failure="QLoRA requires CUDA")
    assert not output.exists()
    output.mkdir()
    marker = output / "existing.txt"
    marker.write_text("keep", encoding="utf-8")
    run(*train, "--adapter", "full", failure="already exists")
    assert marker.read_text(encoding="utf-8") == "keep"
    marker.unlink()
    output.rmdir()
    chip = root / "chip.txt"
    chip.write_text("Answer in one sentence.", encoding="utf-8")
    validation = root / "validation.jsonl"
    validation.write_text(json.dumps({**row, "prompt": " WHICH   CITY? "}) + "\n", encoding="utf-8")
    for adapter_type in ("lora", "qlora", "full"):
        run(*train, "--adapter", adapter_type, "--validation", validation, failure="validation prompt also appears")
    examples.write_text(json.dumps({"prompt": "Which city?", "response": "Lisbon."}) + "\n", encoding="utf-8")
    run(*train, "--method", "dpo", failure="rejected must be nonempty")
    examples.write_text(json.dumps(row) + "\n", encoding="utf-8")
    run(*train, "--learning-rate", "nan", failure="invalid rank or learning rate")

    class OllamaFixture(BaseHTTPRequestHandler):
        request_data = None
        request_path = None

        def do_POST(self):
            data = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
            reply = {"message": {"content": "Fixture reply"}}
            if self.path == "/api/show":
                reply = {"model_info": {}}
                if data["model"] == "remote-alias":
                    reply["remote_host"] = "https://example.invalid"
            self.server.request_path = self.path
            self.server.request_data = data
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(reply).encode())

        def log_message(self, *_):
            pass

    with HTTPServer(("127.0.0.1", 0), OllamaFixture) as server:
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            reply = run("infer", "--backend", "ollama", "--model", "fixture", "--ollama-port", server.server_port,
                        "--memory", memory, "--memory-entries", "1", "--system-file", chip, "--prompt", "Where is Ada?")
            with_memory = server.request_data
            run("infer", "--backend", "ollama", "--model", "fixture", "--ollama-port", server.server_port,
                "--memory", memory, "--context", "128", "--max-tokens", "48", "--prompt", "Where is Ada?")
            without_memory = server.request_data
            run("infer", "--backend", "ollama", "--model", "remote-alias", "--ollama-port", server.server_port,
                "--memory", memory, "--prompt", "Where is Ada?", failure="locally installed Ollama model")
        finally:
            server.shutdown()
            thread.join()
    data = with_memory
    assert reply.strip() == "Fixture reply"
    assert data["model"] == "fixture" and data["stream"] is False
    assert len(data["messages"]) == 2 and data["messages"][1]["role"] == "user"
    assert data["messages"][0] == {"role": "system", "content": "Answer in one sentence."}
    assert "Lives in Lisbon." in data["messages"][1]["content"]
    assert "Cloudy" not in data["messages"][1]["content"] and data["messages"][1]["content"].endswith("Where is Ada?")
    assert without_memory["messages"] == [{"role": "user", "content": "Where is Ada?"}]
    assert server.request_path == "/api/show" and server.request_data == {"model": "remote-alias"}
    bad_gguf = root / "bad.gguf"
    bad_gguf.write_bytes(b"NOPE")
    run("infer", "--backend", "gguf", "--model", bad_gguf, "--prompt", "Test", failure="not a GGUF file")
    return examples


def make_model(path):
    from tokenizers import Tokenizer
    from tokenizers.models import WordLevel
    from tokenizers.pre_tokenizers import Whitespace
    from transformers import GPT2Config, GPT2LMHeadModel, PreTrainedTokenizerFast

    vocabulary = {word: index for index, word in enumerate(
        ["<unk>", "<pad>", "<eos>", "user", "assistant", "Which", "city", "?", "Lisbon", "Paris", ".", ":"])}
    raw = Tokenizer(WordLevel(vocabulary, unk_token="<unk>"))
    raw.pre_tokenizer = Whitespace()
    tokenizer = PreTrainedTokenizerFast(tokenizer_object=raw, unk_token="<unk>", pad_token="<pad>", eos_token="<eos>")
    tokenizer.chat_template = (
        "{% for m in messages %}{{ m.role + ': ' + m.content + eos_token }}{% endfor %}"
        "{% if add_generation_prompt %}{{ 'assistant: ' }}{% endif %}"
    )
    tokenizer.save_pretrained(path)
    GPT2LMHeadModel(GPT2Config(vocab_size=len(tokenizer), n_positions=128, n_embd=16, n_layer=2, n_head=2,
                             eos_token_id=tokenizer.eos_token_id, pad_token_id=tokenizer.pad_token_id)).save_pretrained(path)


def check_training(root, examples):
    import torch
    from safetensors.torch import load_file, save_file
    from transformers import AutoModelForCausalLM, AutoTokenizer
    from peft import PeftModel

    base = root / "tiny-model"
    make_model(base)
    validation = root / "ml-validation.jsonl"
    validation.write_text('{"prompt":"Which city was mentioned?","response":"Lisbon.","rejected":"Paris."}\n', encoding="utf-8")
    for adapter_type, method in (("lora", "sft"), ("rslora", "dpo"), ("dora", "sft")):
        adapter = root / adapter_type
        train = ("train", "--model", base, "--examples", examples, "--max-length", "128", "--device", "cpu",
                 "--adapter", adapter_type, "--method", method, "--validation", validation, "--output", adapter)
        report = json.loads(run_here(*train))
        assert report["optimizer_steps"] == 1 and report["validation_loss"] > 0
        assert report["device"] == "cpu" and len(report["epoch_losses"]) == 1
        if method == "dpo":
            assert math.isclose(report["epoch_losses"][0], math.log(2), abs_tol=1e-5)
        tensors = load_file(adapter / "adapter_model.safetensors")
        assert any(tensor.count_nonzero().item() for key, tensor in tensors.items() if "lora_B" in key)
        run_here(*train, failure="already exists")
        output = root / f"{adapter_type}-merged"
        run_here("merge", "--base", base, "--adapter", adapter, "--output", output)
        tokenizer = AutoTokenizer.from_pretrained(base)
        inputs = tokenizer("Which city?", return_tensors="pt")
        before = AutoModelForCausalLM.from_pretrained(base).eval()
        expected = PeftModel.from_pretrained(before, adapter).eval()
        actual = AutoModelForCausalLM.from_pretrained(output).eval()
        with torch.no_grad():
            torch.testing.assert_close(actual(**inputs).logits, expected(**inputs).logits, atol=1e-6, rtol=1e-5)
    original_weights = (base / "model.safetensors").read_bytes()
    before = AutoModelForCausalLM.from_pretrained(base).eval()
    for method in ("sft", "dpo"):
        output = root / f"full-{method}"
        train = ("train", "--model", base, "--examples", examples, "--max-length", "128", "--device", "cpu",
                 "--adapter", "full", "--method", method, "--validation", validation, "--output", output)
        report = json.loads(run_here(*train))
        assert report["artifact"] == "standalone" and report["optimizer_steps"] == 1
        assert report["trainable_parameters"] == sum(parameter.numel() for parameter in before.parameters())
        assert report["validation_loss"] > 0 and "adapter_sha256" not in report
        if method == "dpo":
            assert math.isclose(report["epoch_losses"][0], math.log(2), abs_tol=1e-5)
        assert not (output / "adapter_config.json").exists()
        actual = AutoModelForCausalLM.from_pretrained(output).eval()
        old_parameters = dict(before.named_parameters())
        for key in ("transformer.wte.weight", "transformer.h.0.mlp.c_fc.weight", "transformer.h.1.mlp.c_fc.weight"):
            assert not torch.equal(old_parameters[key], actual.get_parameter(key)), key
        assert AutoTokenizer.from_pretrained(output).chat_template
        run_here(*train, failure="already exists")
        run_here("merge", "--base", base, "--adapter", output, "--output", root / "invalid-full-merge",
                 failure="standalone checkpoint")
    assert (base / "model.safetensors").read_bytes() == original_weights
    nonfloating = root / "nonfloating-model"
    make_model(nonfloating)
    weights = nonfloating / "model.safetensors"
    tensors = load_file(weights)
    tensors["transformer.h.0.mlp.c_fc.weight"] = tensors["transformer.h.0.mlp.c_fc.weight"].to(torch.int8)
    save_file(tensors, weights, metadata={"format": "pt"})
    run_here("train", "--model", nonfloating, "--examples", examples, "--output", root / "invalid-full",
             "--adapter", "full", "--device", "cpu", failure="needs an unquantized floating-point weight")
    assert not (root / "invalid-full").exists()
    if not torch.cuda.is_available():
        run_here("train", "--model", base, "--examples", examples, "--output", root / "invalid-qlora",
                 "--adapter", "qlora", failure="QLoRA requires CUDA")
        assert not (root / "invalid-qlora").exists()
    wrong_base = root / "wrong-model"
    make_model(wrong_base)
    run_here("merge", "--base", wrong_base, "--adapter", root / "lora", "--output", root / "wrong-merge",
             failure="Base files do not match")
    oversized = root / "oversized.jsonl"
    oversized.write_text(json.dumps({"prompt": "Which " * 150, "response": "Lisbon."}), encoding="utf-8")
    run_here("train", "--model", base, "--examples", oversized, "--output", root / "too-long",
             "--max-length", "128", failure="limit is 128")


def check_cuda_qlora(root, examples):
    import torch
    from safetensors.torch import load_file
    from transformers import AutoModelForCausalLM

    base = root / "qlora-base"
    make_model(base)
    adapter = root / "qlora"
    output = root / "qlora-merged"
    report = json.loads(run_here("train", "--model", base, "--examples", examples, "--device", "cuda",
                                 "--adapter", "qlora", "--output", adapter))
    assert report["optimizer_steps"] == 1 and report["base_quantization"] == "nf4"
    assert report["quantization_compute_dtype"] in {"bfloat16", "float16"}
    weights = load_file(adapter / "adapter_model.safetensors")
    assert any(tensor.count_nonzero().item() for key, tensor in weights.items() if "lora_B" in key)
    run_here("merge", "--base", base, "--adapter", adapter, "--output", output)
    merged = AutoModelForCausalLM.from_pretrained(output).eval()
    with torch.no_grad():
        assert torch.isfinite(merged(torch.tensor([[3, 4]])).logits).all().item()


def check_weights(root):
    import torch
    from safetensors.torch import load_file, save_file

    config = root / "config.json"
    config.write_text('{"model_type":"fixture"}', encoding="utf-8")
    weights = {name: root / f"{name}.safetensors" for name in ("base", "source", "anchor", "output", "vector", "bad")}
    for name, value in (("base", 2), ("source", 6), ("anchor", 4)):
        save_file({"weight": torch.tensor([value], dtype=torch.float32), "position": torch.tensor([1])}, weights[name])
    common = ("weights", "--base", weights["base"], "--base-config", config, "--source-config", config)
    run_here(*common, "--source", weights["source"], "--scale", "0.25", "--output", weights["output"])
    assert load_file(weights["output"])["weight"].item() == 3
    assert load_file(weights["output"])["position"].item() == 1
    run_here(*common, "--source", weights["source"], "--anchor", weights["anchor"], "--anchor-config", config,
             "--scale", "-0.5", "--output", weights["vector"])
    assert load_file(weights["vector"])["weight"].item() == 1
    save_file({"weight": torch.tensor([float("nan")]), "position": torch.tensor([1])}, weights["bad"])
    run_here(*common, "--source", weights["bad"], "--scale", "1", "--output", root / "invalid.safetensors",
             failure="checkpoint contains nonfinite")
    assert not (root / "invalid.safetensors").exists()
    save_file({"weight": torch.tensor([1.0, 2.0]), "position": torch.tensor([1])}, weights["bad"])
    run_here(*common, "--source", weights["bad"], "--scale", "1", "--output", root / "invalid.safetensors",
             failure="shape or dtype differs")
    different_config = root / "other-config.json"
    different_config.write_text('{"model_type":"different"}', encoding="utf-8")
    run_here("weights", "--base", weights["base"], "--base-config", config, "--source", weights["source"],
             "--source-config", different_config, "--scale", "1", "--output", root / "invalid.safetensors",
             failure="Model configurations differ")
    run_here(*common, "--source", weights["base"], "--scale", "1", "--output", weights["output"], failure="already exists")
    original = load_file(weights["base"])["weight"].item()
    assert original == 2


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ml", action="store_true")
    parser.add_argument("--cuda-qlora", action="store_true", help="Run an NF4 training and merge smoke test on CUDA")
    args = parser.parse_args()
    if args.ml or args.cuda_qlora:
        ENV.update(TOKENIZERS_PARALLELISM="false")
        os.environ.update(ENV)
    with tempfile.TemporaryDirectory(prefix="distill-bridge-") as temp:
        root = Path(temp)
        examples = check_cli(root)
        print("PASS offline workspace checks, invalid data rejection and loopback Ollama request")
        if args.ml:
            check_training(root, examples)
            check_weights(root)
            print("PASS CPU LoRA, rsLoRA DPO, DoRA, full-weight SFT and DPO, adapter merge parity and safetensors arithmetic")
        if args.cuda_qlora:
            check_cuda_qlora(root, examples)
            print("PASS CUDA NF4 QLoRA training and CPU merge")


if __name__ == "__main__":
    main()
