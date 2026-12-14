from __future__ import annotations

import hashlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import diffusion

try:
    from PIL import Image
except ImportError:
    Image = None


CLI = Path(__file__).with_name("diffusion.py")


class CommandTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.folder = Path(self.temporary.name)

    def run_cli(self, *arguments, success=True):
        result = subprocess.run(
            [sys.executable, str(CLI), *arguments],
            cwd=self.folder,
            capture_output=True,
            text=True,
            check=False,
        )
        self.assertEqual(result.returncode, 0 if success else 2, result.stderr)
        return result

    def test_generate_profiles_are_dry_and_have_family_defaults(self):
        expected = {
            "sd15": ("StableDiffusionPipeline", 512, 25, 7.5),
            "sdxl": ("StableDiffusionXLPipeline", 1024, 25, 5.0),
            "sdxl-lcm": ("StableDiffusionXLPipeline", 1024, 4, 0),
            "flux-schnell": ("FluxPipeline", 1024, 4, 0),
        }
        for profile, defaults in expected.items():
            with self.subTest(profile=profile):
                result = self.run_cli("generate", "--profile", profile, "--prompt", "paper fox", "--dry-run")
                plan = json.loads(result.stdout)
                self.assertEqual(tuple(plan[key] for key in ("pipeline", "width", "steps", "guidance")), defaults)
                self.assertEqual(len(plan["revision"]), 40)
                if profile == "sdxl-lcm":
                    self.assertEqual(plan["scheduler"], "LCMScheduler")
                    self.assertEqual(plan["adapters"][0]["name"], "lcm")
        self.assertEqual(list(self.folder.iterdir()), [])

    def test_invalid_generation_is_rejected(self):
        invalid = (
            ("--profile", "sdxl-lcm", "--steps", "30"),
            ("--profile", "flux-schnell", "--guidance", "3.5"),
            ("--profile", "flux-schnell", "--width", "520"),
            ("--profile", "sd15", "--height", "510"),
            ("--guidance", "nan"),
            ("--output", "fox.jpg"),
            ("--device", "cpu", "--offload", "model"),
            ("--lora", "missing.safetensors"),
        )
        for extra in invalid:
            with self.subTest(extra=extra):
                self.run_cli("generate", "--prompt", "fox", "--dry-run", *extra, success=False)
        output = self.folder / "existing.png"
        output.write_text("unchanged", encoding="utf-8")
        self.run_cli("generate", "--prompt", "fox", "--dry-run", "--output", output.name, success=False)
        self.assertEqual(output.read_text(encoding="utf-8"), "unchanged")

    def test_local_adapter_is_planned_with_lcm(self):
        (self.folder / "style.safetensors").touch()
        plan = json.loads(self.run_cli("generate", "--profile", "sdxl-lcm", "--prompt", "fox", "--lora",
                                      "style.safetensors", "--lora-scale", "0.6", "--dry-run").stdout)
        self.assertEqual([(item["name"], item["scale"]) for item in plan["adapters"]], [("lcm", 1.0), ("style", 0.6)])
        self.assertEqual(plan["adapters"][1]["weight_name"], "style.safetensors")

    @unittest.skipUnless(Image, "Pillow is required for image preparation")
    def test_prepare_and_train_plan(self):
        images = self.folder / "images"
        images.mkdir()
        Image.new("RGB", (8, 8)).save(images / "1.png")
        Image.new("RGB", (8, 8)).save(images / "scarf.jpg")
        (self.folder / "examples.jsonl").write_text(
            '{"prompt":"describe this","response":"Fox with a green scarf"}\n\n'
            '{"prompt":"describe this","response":"Fox with a blue scarf","image":"scarf.jpg"}\n',
            encoding="utf-8",
        )
        self.run_cli("prepare", "--examples", "examples.jsonl", "--images", "images", "--output", "dataset")
        dataset = self.folder / "dataset"
        metadata = [json.loads(line) for line in (dataset / "metadata.jsonl").read_text(encoding="utf-8").splitlines()]
        self.assertEqual(metadata, [{"file_name": "000001.png", "text": "Fox with a green scarf"},
                                    {"file_name": "000002.jpg", "text": "Fox with a blue scarf"}])
        self.assertEqual((dataset / "000001.png").read_bytes(), (images / "1.png").read_bytes())
        plan = json.loads(self.run_cli("train", "--dataset", "dataset", "--output", "adapter", "--dry-run").stdout)
        self.assertEqual(plan["image_count"], 2)
        self.assertIn("--train_data_dir", plan["arguments"])
        self.assertNotIn("--push_to_hub", plan["arguments"])
        self.assertFalse((self.folder / "adapter").exists())
        (dataset / "000001.png").unlink()
        self.run_cli("train", "--dataset", "dataset", "--output", "adapter", "--dry-run", success=False)

    def test_invalid_inputs_do_not_publish_dataset(self):
        images = self.folder / "images"
        images.mkdir()
        (images / "1.png").write_bytes(b"invalid image")
        rows = ['bad json', '{"prompt":"x","response":"y","image":"../secret.png"}', '{"prompt":"x","response":""}']
        if Image:
            rows.append('{"prompt":"x","response":"y"}')
        for row in rows:
            with self.subTest(row=row):
                (self.folder / "examples.jsonl").write_text(row + "\n", encoding="utf-8")
                result = self.run_cli("prepare", "--examples", "examples.jsonl", "--images", "images", "--output", "dataset", success=False)
                self.assertIn("line 1", result.stderr)
                self.assertFalse((self.folder / "dataset").exists())

    def test_trainer_download_requires_expected_digest(self):
        target = self.folder / "upstream.py"
        code = b"print('example')\n"
        with patch.object(diffusion, "urlopen", return_value=io.BytesIO(b"unexpected")):
            with self.assertRaisesRegex(diffusion.CliError, "SHA-256"):
                diffusion.fetch_trainer(target)
        self.assertFalse(target.exists())
        with patch.object(diffusion, "urlopen", return_value=io.BytesIO(code)):
            with patch.object(diffusion, "TRAINER_SHA256", hashlib.sha256(code).hexdigest()):
                diffusion.fetch_trainer(target)
        self.assertEqual(target.read_bytes(), code)


if __name__ == "__main__":
    unittest.main()
