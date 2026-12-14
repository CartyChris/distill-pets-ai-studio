"""Run plan tests with Python alone, or add --mlx for the Apple Silicon smoke."""

from argparse import Namespace
import contextlib
import io
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import mlx_train

SCRIPT = Path(mlx_train.__file__).resolve()
ROWS = [{"prompt": "dog", "response": "barks", "system": "answer", "rejected": "swims"}]


def invoke(model, examples, output, *options):
    return subprocess.run([
        sys.executable, str(SCRIPT), "--model", str(model), "--examples", str(examples),
        "--output", str(output), *options,
    ], capture_output=True, text=True)


class PlanTests(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.base = root / "local base"
        self.base.mkdir()
        self.config = self.base / "config.json"
        self.config.write_text('{"model_type":"llama"}', encoding="utf-8")
        (self.base / "model.safetensors").write_bytes(b"dry-run fixture")
        (self.base / "tokenizer_config.json").write_text("{}", encoding="utf-8")
        self.examples = root / "examples.jsonl"
        self.examples.write_text(json.dumps(ROWS[0]) + "\n", encoding="utf-8")
        self.output = root / "new" / "trained"

    def plan(self, method, *options):
        result = invoke(self.base, self.examples, self.output,
                        "--method", method, "--dry-run", *options)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertFalse(self.output.parent.exists())
        return json.loads(result.stdout)

    def test_all_methods_and_paths(self):
        for method in mlx_train.METHODS:
            with self.subTest(method=method):
                plan = self.plan(method, "--standalone", "--iters", "2")
                self.assertEqual(plan["method"], method)
                self.assertEqual(plan["status"], "dry_run")
                self.assertEqual(plan["examples"], 1)
                self.assertEqual(len(plan["examples_sha256"]), 64)
                self.assertEqual(plan["standalone"], str(self.output / "model"))
                commands = plan["commands"]
                worker = next(command for command in commands if "_train" in command)
                self.assertEqual(worker[worker.index("--model") + 1], plan["training_base"])
                self.assertEqual(worker[worker.index("--iters") + 1], "2")
                if method == "full":
                    self.assertIsNone(plan["adapter"])
                    self.assertEqual(commands, [worker])
                else:
                    self.assertEqual(plan["adapter"], str(self.output / "adapter"))
                    self.assertIn("fuse", commands[-1])
                if method == "qlora":
                    self.assertIn("convert", commands[0])
                    self.assertEqual(commands[0][commands[0].index("--q-bits") + 1], "4")
                    self.assertEqual(plan["training_base"], str(self.output / "base-4bit"))
                    self.assertIn("--dequantize", commands[-1])
                else:
                    self.assertEqual(plan["training_base"], str(self.base))
                    self.assertNotIn("--dequantize", commands[-1])

    def test_default_artifacts(self):
        self.assertIsNone(self.plan("lora")["standalone"])
        self.assertIsNone(self.plan("qlora")["standalone"])
        self.assertTrue(self.plan("full")["standalone"])

    def test_messages_include_system_prompt_and_preferred_completion(self):
        expected = {"messages": [
            {"role": "system", "content": "answer"},
            {"role": "user", "content": "dog"},
            {"role": "assistant", "content": "barks"},
        ]}
        self.assertEqual(list(mlx_train.chat_rows(ROWS)), [expected])

    def test_completion_alignment_and_length_validation(self):
        class FakeChatDataset:
            def __init__(self, rows, tokenizer, mask_prompt):
                self.rows = rows
                self.tokenizer = tokenizer
                self.mask_prompt = mask_prompt

            def __getitem__(self, index):
                return [1, 2, 3], 2 if self.mask_prompt else 0

        fake_datasets = Namespace(CacheDataset=lambda data: data, ChatDataset=FakeChatDataset)
        rows = list(mlx_train.chat_rows(ROWS))
        tokenizer = Namespace(apply_chat_template=lambda *args, **kwargs: [1, 2])
        with patch.dict(sys.modules, {"mlx_lm.tuner.datasets": fake_datasets}):
            self.assertEqual(mlx_train.checked_dataset(rows, tokenizer, 3, 3)[0], ([1, 2, 3], 2))
            with self.assertRaisesRegex(mlx_train.BridgeError, "max-seq-length"):
                mlx_train.checked_dataset(rows, tokenizer, 2, 3)
            with self.assertRaisesRegex(mlx_train.BridgeError, "context length"):
                mlx_train.checked_dataset(rows, tokenizer, 3, 2)
            tokenizer.apply_chat_template = lambda *args, **kwargs: [1, 4]
            with self.assertRaisesRegex(mlx_train.BridgeError, "aligned assistant completion"):
                mlx_train.checked_dataset(rows, tokenizer, 3, 3)

    def test_invalid_inputs(self):
        def rejected(expected, *options, model=None, output=None):
            result = invoke(model or self.base, self.examples, output or self.output,
                            "--method", "lora", "--dry-run", *options)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn(expected, result.stderr)
            self.assertFalse(self.output.exists())

        rejected("local directory", model="owner/not-a-local-model")
        rejected("positive", "--iters", "0")
        rejected("batch size", "--batch-size", "2")
        rejected("finite", "--learning-rate", "nan")
        rejected("at least 2", "--max-seq-length", "1")
        rejected("outside the base", output=self.base / "output")
        occupied = self.base.parent / "occupied"
        occupied.mkdir()
        rejected("already exists", output=occupied)
        self.config.write_text('{"model_type":"llama","quantization":{"bits":4}}', encoding="utf-8")
        rejected("floating-point")
        self.config.write_text('{"model_type":"llama","model_file":"local.py"}', encoding="utf-8")
        rejected("Custom MLX model code")
        self.config.write_text('{"model_type":"llama"}', encoding="utf-8")
        self.examples.write_text('{"prompt":"dog","response":4}', encoding="utf-8")
        rejected("response must be nonempty text")
        self.examples.write_text("", encoding="utf-8")
        rejected("found 0 training rows")
        self.examples.write_text("{", encoding="utf-8")
        rejected("examples.jsonl:1")

    def test_dry_run_skips_platform_and_training(self):
        with patch.object(mlx_train, "check_runtime", side_effect=AssertionError("checks MLX")), \
                patch.object(mlx_train.subprocess, "run", side_effect=AssertionError("runs a child")), \
                contextlib.redirect_stdout(io.StringIO()) as output:
            result = mlx_train.main([
                "--model", str(self.base), "--method", "full", "--examples", str(self.examples),
                "--output", str(self.output), "--dry-run",
            ])
        self.assertEqual(result, 0)
        self.assertEqual(json.loads(output.getvalue())["status"], "dry_run")

    def test_failed_worker_cleans_output_and_runs_offline(self):
        args = Namespace(model=self.base, method="lora", examples=self.examples, output=self.output,
                         standalone=False, batch_size=1, iters=1, learning_rate=1e-5, max_seq_length=64)
        plan, rows = mlx_train.make_plan(args)

        def fail(command, *, env, check):
            self.assertEqual(command, plan["commands"][0])
            self.assertEqual(env["HF_HUB_OFFLINE"], "1")
            self.assertTrue(check)
            data = (self.output / ".work" / "train.jsonl").read_text(encoding="utf-8")
            self.assertEqual(json.loads(data), next(mlx_train.chat_rows(ROWS)))
            raise subprocess.CalledProcessError(1, command)

        with patch.object(mlx_train, "check_runtime"), patch.object(mlx_train.subprocess, "run", fail):
            with self.assertRaises(subprocess.CalledProcessError):
                mlx_train.run_training(plan, rows)
        self.assertFalse(self.output.exists())


@unittest.skipUnless("--mlx" in sys.argv, "requires explicit --mlx")
class AppleSiliconSmoke(unittest.TestCase):
    def test_tiny_local_checkpoint(self):
        mlx_train.check_runtime()
        import mlx.core as mx
        from mlx_lm.models.llama import Model, ModelArgs
        from mlx_lm.utils import load, save
        from tokenizers import Tokenizer
        from tokenizers.models import WordLevel
        from tokenizers.pre_tokenizers import Whitespace
        from transformers import PreTrainedTokenizerFast

        with TemporaryDirectory() as temporary:
            root = Path(temporary)
            base = root / "base"
            base.mkdir()
            rows = root / "reviewed.jsonl"
            rows.write_text(json.dumps(ROWS[0]) + "\n", encoding="utf-8")
            vocab = {word: i for i, word in enumerate(
                ("[UNK]", "[EOS]", "dog", "barks", "answer", "system", "user", "assistant")
            )}
            backend = Tokenizer(WordLevel(vocab, unk_token="[UNK]"))
            backend.pre_tokenizer = Whitespace()
            tokenizer = PreTrainedTokenizerFast(
                tokenizer_object=backend, unk_token="[UNK]", eos_token="[EOS]",
            )
            tokenizer.chat_template = (
                "{% for m in messages %}{{ m.role }} {{ m.content }} "
                "{% endfor %}{% if add_generation_prompt %}assistant {% endif %}"
            )
            config = {
                "model_type": "llama", "hidden_size": 64, "num_hidden_layers": 1,
                "num_attention_heads": 4, "intermediate_size": 128, "rms_norm_eps": 1e-5,
                "max_position_embeddings": 64, "vocab_size": len(vocab),
                "tie_word_embeddings": False,
            }
            mx.random.seed(0)
            save(base, base, Model(ModelArgs.from_dict(config)), tokenizer, config)
            base_model, _ = load(base)
            sample = mx.array([[2, 3]])
            for method in mlx_train.METHODS:
                with self.subTest(method=method):
                    output = root / method
                    result = invoke(base, rows, output, "--method", method, "--iters", "1",
                                    "--standalone", "--learning-rate", "0.01", "--max-seq-length", "64")
                    self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
                    self.assertFalse((output / ".work").exists())
                    model, _, saved_config = load(output / "model", return_config=True)
                    self.assertTrue(mx.all(mx.isfinite(model(sample))).item())
                    if method == "full":
                        self.assertFalse(mx.array_equal(base_model.model.norm.weight,
                                                        model.model.norm.weight).item())
                        self.assertFalse(mx.array_equal(base_model.lm_head.weight,
                                                        model.lm_head.weight).item())
                        self.assertFalse(mx.array_equal(base_model.model.embed_tokens.weight,
                                                        model.model.embed_tokens.weight).item())
                    else:
                        adapter_base = output / "base-4bit" if method == "qlora" else base
                        adapted, _, adapter_config = load(
                            adapter_base, adapter_path=output / "adapter", return_config=True,
                        )
                        self.assertTrue(mx.all(mx.isfinite(adapted(sample))).item())
                        self.assertTrue(mx.allclose(adapted(sample), model(sample),
                                                   rtol=0.02, atol=0.02).item())
                        if method == "qlora":
                            self.assertEqual(adapter_config["quantization"]["bits"], 4)
                            self.assertNotIn("quantization", saved_config)


if __name__ == "__main__":
    if "--mlx" in sys.argv:
        sys.argv.remove("--mlx")
        unittest.main()
    else:
        unittest.main(defaultTest="PlanTests")
