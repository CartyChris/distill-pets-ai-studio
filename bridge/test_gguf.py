import contextlib
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import gguf_coach


class FakeLlama:
    calls = []
    metadata = {"tokenizer.chat_template": "fake"}
    closed = False
    length_candidate = False

    def __init__(self, **kwargs):
        self.calls.clear()
        self.__class__.closed = False

    def reset(self):
        pass

    def close(self):
        self.__class__.closed = True

    def create_chat_completion(self, *, messages, **kwargs):
        self.calls.append(messages)
        prompt = messages[-1]["content"]
        candidate = messages[0]["role"] == "system"
        if prompt == "Oversized development prompt":
            raise ValueError("Requested tokens (900) exceed context window of 512")
        value = {"Add six and three": "9", "Add ten and eight": "18"}[prompt] if candidate else "wrong"
        finish = "length" if self.length_candidate and candidate else "stop"
        return {"choices": [{"message": {"content": value}, "finish_reason": finish}],
                "usage": {"prompt_tokens": 12, "completion_tokens": 1}}


class CoachTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        self.model = self.root / "test.gguf"
        self.model.write_bytes(b"GGUF" + bytes(20))
        self.dev = self.root / "dev.jsonl"
        self.blind = self.root / "blind.jsonl"
        self.data(self.dev, [("Add six and three", "9")])
        self.data(self.blind, [("Add ten and eight", "18")])
        self.candidate = self.root / "candidate.txt"
        self.candidate.write_text("Reply with a single integer.\n", encoding="utf-8")
        self.report = self.root / "results.json"

    @staticmethod
    def data(path, examples):
        path.write_text("".join(json.dumps({"prompt": prompt, "response": answer}) + "\n"
                                for prompt, answer in examples), encoding="utf-8")

    def run_cli(self, mode, *options, status=0):
        args = [mode, "--model", str(self.model), "--examples", str(self.dev),
                "--held-out", str(self.blind), "--prompt-file", str(self.candidate),
                "--output", str(self.report), *options]
        stderr = io.StringIO()
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(stderr):
            self.assertEqual(gguf_coach.main(args), status, stderr.getvalue())
        return stderr.getvalue()

    def load_report(self):
        return json.loads(self.report.read_text(encoding="utf-8"))

    def test_blind_order_candidate_copy_and_report(self):
        with patch("gguf_coach.load_llama", return_value=(FakeLlama, "test-version")):
            self.run_cli("coach")
        report = self.load_report()
        self.assertEqual(report["status"], "complete")
        self.assertEqual(report["development"]["candidate"]["exact_match_rate"], 1.0)
        self.assertEqual(report["held_out"]["candidate"]["numerical_match_rate"], 1.0)
        self.assertEqual(report["held_out"]["exact_pairs"]["candidate_only"], 1)
        self.assertEqual(report["promotion"], "manual_review")
        self.assertEqual(self.report.with_suffix(".prompt.txt").read_bytes(), self.candidate.read_bytes())
        self.assertEqual([messages[-1]["content"] for messages in FakeLlama.calls],
                         ["Add six and three"] * 2 + ["Add ten and eight"] * 2)
        self.assertEqual({message["role"] for call in FakeLlama.calls for message in call}, {"system", "user"})
        self.assertNotIn("Add ten and eight", self.report.read_text())
        self.assertNotIn("cases", report["held_out"])
        self.assertTrue(FakeLlama.closed)

    def test_coach_selects_on_development_even_if_held_out_is_worse(self):
        class TwoCandidates(FakeLlama):
            def create_chat_completion(self, *, messages, **kwargs):
                result = super().create_chat_completion(messages=messages, **kwargs)
                if messages[0]["role"] == "system":
                    better_on_development = messages[0]["content"].startswith("Alternate")
                    is_development = messages[-1]["content"] == "Add six and three"
                    if better_on_development != is_development:
                        result["choices"][0]["message"]["content"] = "wrong"
                return result

        alternate = self.root / "alternate.txt"
        alternate.write_text("Alternate system prompt", encoding="utf-8")
        with patch("gguf_coach.load_llama", return_value=(TwoCandidates, "test-version")):
            self.run_cli("coach", "--candidate", str(alternate))
        self.assertEqual(len(TwoCandidates.calls), 5)
        self.assertIn("Alternate", TwoCandidates.calls[-1][0]["content"])
        report = self.load_report()
        self.assertEqual(report["selected_candidate"], 2)
        self.assertEqual(report["development"]["candidate"]["exact_match_rate"], 1.0)
        self.assertEqual(report["held_out"]["candidate"]["exact_match_rate"], 0.0)
        self.assertEqual(self.report.with_suffix(".prompt.txt").read_bytes(), alternate.read_bytes())

    def test_truncation_and_oversize_do_not_count_as_success(self):
        self.data(self.dev, [("Oversized development prompt", "1"), ("Add six and three", "9")])
        with patch("gguf_coach.load_llama", return_value=(FakeLlama, "test-version")), \
                patch.object(FakeLlama, "length_candidate", True):
            self.run_cli("benchmark")
        report = self.load_report()
        self.assertEqual(report["status"], "incomplete")
        candidate = report["development"]["candidate"]
        self.assertEqual(candidate["length_limited"], 1)
        self.assertEqual(candidate["prompt_overflow"], 1)
        self.assertEqual(candidate["exact_match_rate"], 0.0)
        self.assertIsNone(report["saved_prompt"])

    def test_dry_run_does_not_load_backend_or_copy_candidate(self):
        with patch("gguf_coach.load_llama", side_effect=AssertionError("backend loaded")):
            self.run_cli("coach", "--dry-run")
        self.assertEqual(self.load_report()["status"], "dry_run")
        self.assertFalse(self.report.with_suffix(".prompt.txt").exists())

    def test_held_out_overlap_and_prompt_leakage_are_rejected(self):
        self.data(self.blind, [(" ＡＤＤ  SIX and three ", "9")])
        self.assertIn("overlap", self.run_cli("benchmark", "--dry-run", status=1))
        self.data(self.blind, [("Add ten and eight", "18")])
        self.candidate.write_text("Example: Add ten and eight. Answer carefully.\n", encoding="utf-8")
        self.assertIn("contains a held-out prompt", self.run_cli("benchmark", "--dry-run", status=1))
        self.assertFalse(self.report.exists())

    def test_existing_output_and_identical_system_prompts_are_rejected(self):
        self.report.write_text("keep me", encoding="utf-8")
        self.assertIn("new output", self.run_cli("coach", "--dry-run", status=1))
        self.assertEqual(self.report.read_text(), "keep me")
        self.report.unlink()
        self.assertIn("must differ", self.run_cli("coach", "--dry-run", "--original-prompt-file",
                                                str(self.candidate), status=1))

    def test_number_sequence_and_lexical_f1(self):
        self.assertTrue(gguf_coach.score("The credits are +1,200 and −2.50", "1200 then -2.5")["numerical_match"])
        self.assertFalse(gguf_coach.score("A drop of 2, then 1", "1 then 2")["numerical_match"])
        self.assertIsNone(gguf_coach.score("little pet", "pet")["numerical_match"])
        self.assertAlmostEqual(gguf_coach.score("little little pet", "little pet")["lexical_f1"], 0.8)


if __name__ == "__main__":
    unittest.main()
