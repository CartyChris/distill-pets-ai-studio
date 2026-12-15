"""Run with python test_latent_lesson.py, optionally in the bridge environment."""
import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

import latent_lesson as lesson
from test_pair_lab import fixture


class LessonTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.rows = fixture(6)
        self.write(self.rows[:4], self.rows[4:])

    def write(self, train, heldout):
        for name, rows in (("train", train), ("heldout", heldout)):
            (self.root / f"{name}-pairs.jsonl").write_text(
                "".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")

    def test_withdrawal(self):
        for pair in self.rows[:2]:
            prompt = pair["a"]["prompt"]
            full, partial, bare = [lesson.scaffold(prompt, stage) for stage in range(3)]
            self.assertTrue(full.startswith(partial) and partial.startswith(bare))
            self.assertEqual(bare, prompt)
            self.assertEqual(full.count("="), 2)
            self.assertEqual(partial.count("="), 1)

    def test_plan_and_split(self):
        args = ["--data", str(self.root)]
        self.assertEqual(lesson.run(args)["updates"], 24)
        self.assertEqual(len(list(self.root.iterdir())), 2)
        with self.assertRaisesRegex(ValueError, "--train"):
            lesson.run(args + ["--model", "some-id"])
        with self.assertRaisesRegex(ValueError, "local full"):
            lesson.run(args + ["--train", "--model", str(self.root), "--out", "unused"])
        self.write(self.rows[:4], self.rows[3:])
        with self.assertRaises(ValueError):
            lesson.run(args)

    @unittest.skipUnless(all(importlib.util.find_spec(name) for name in
                             ("torch", "transformers", "peft", "safetensors")), "bridge runtime optional")
    def test_gradient_and_round_trip(self):
        import torch
        from tokenizers import ByteLevelBPETokenizer
        from transformers import GPT2Config, GPT2LMHeadModel, GPT2TokenizerFast
        torch.set_num_threads(1)
        torch.manual_seed(42)
        base = self.root / "base"
        out = self.root / "lesson"
        base.mkdir()
        bpe = ByteLevelBPETokenizer()
        bpe.train_from_iterator([" yes no"], vocab_size=257, special_tokens=["<|endoftext|>"])
        bpe.save_model(str(base))
        tokenizer = GPT2TokenizerFast(vocab_file=str(base / "vocab.json"), merges_file=str(base / "merges.txt"))
        tokenizer.save_pretrained(base)
        model = GPT2LMHeadModel(GPT2Config(n_layer=1, n_head=2, n_embd=12,
                                          n_positions=192, vocab_size=len(tokenizer),
                                          bos_token_id=0, eos_token_id=0))
        model.save_pretrained(base)
        states = []

        def capture(module, inputs, output):
            states.append(output.last_hidden_state)
            states[-1].retain_grad()

        model.transformer.register_forward_hook(capture)
        hidden = lesson.boundary(model, torch.tensor([[3, 1, 2]]))
        hidden.sum().square().add(hidden.square().sum()).backward()
        self.assertEqual([s.shape[1] for s in states], [3, 4, 5, 6, 7])
        self.assertGreater(states[0].grad.abs().sum().item(), 0)
        model.eval()
        prefix = torch.tensor([[3, 1, 2]])
        bare = lesson.boundary(model, prefix)
        forced = lesson.boundary(model, prefix, torch.tensor([[7, 6]]))
        torch.testing.assert_close(bare, forced[:, :1])
        args = ["--data", str(self.root)]
        train = args + ["--train", "--model", str(base), "--out", str(out)]
        report = lesson.run(train)
        self.assertTrue((out / "readout.safetensors").is_file())
        saved = GPT2LMHeadModel.from_pretrained(out, local_files_only=True)
        self.assertFalse(torch.equal(model.transformer.wte.weight, saved.transformer.wte.weight))
        self.assertEqual(report["after"], lesson.run(args + ["--evaluate", str(out)])["after"])
        with self.assertRaises(FileExistsError):
            lesson.run(train)
        self.write(self.rows[4:], self.rows[:4])
        with self.assertRaisesRegex(ValueError, "split"):
            lesson.run(args + ["--evaluate", str(out)])


if __name__ == "__main__":
    unittest.main()
