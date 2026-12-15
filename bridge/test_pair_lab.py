"""CPU checks for pair_lab.py. Run with python3 test_pair_lab.py."""
import json
import random
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

import pair_lab as lab


def fixture(n=160):
    rng = random.Random(12)
    rows = []
    for i in range(n):
        family = "balance" if i % 2 else "race"
        x, y, z = rng.randrange(28, 64), rng.randrange(10, 30), rng.randrange(1, 25)
        tie = x + y - z

        def side(w):
            if family == "balance":
                prompt = f"Start at {x}. Add {y}. Subtract {z}. Is the result above {w}?"
            else:
                prompt = f"Red starts at {x} and gains {y}. Blue starts at {z} and gains {w}. Is Red ahead?"
            return {"prompt": prompt, "label": "yes" if tie > w else "no"}

        a, b = side(tie - rng.randint(1, 4)), side(tie + rng.randint(0, 3))
        if rng.random() < 0.5:
            a, b = b, a
        rows.append(dict(id=str(i), family=family, a=a, b=b))
    return rows


class PairLab(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.model = self.root / "model.json"
        self.rows = fixture()
        self.train = self.write("train", self.rows[:120])
        self.test = self.write("test", self.rows[120:])

    def write(self, name, rows):
        path = self.root / name
        path.write_text("".join(json.dumps(r) + "\n" for r in rows), encoding="utf8")
        return path

    def cli(self, *args, ok=True):
        proc = subprocess.run([sys.executable, lab.__file__, *args], capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0 if ok else 1, proc.stderr)
        if ok:
            return json.loads(proc.stdout)
        self.assertNotIn("Traceback", proc.stderr)

    def test_learning_and_reload(self):
        args = ("train", self.train, "--test", self.test, "--out", self.model)
        result = self.cli(*args)
        self.assertEqual(result["test_pairs"], 40)
        self.assertGreater(result["after"]["both_right"], result["before"]["both_right"])
        self.assertGreater(result["after"]["both_right"], .85)
        self.assertGreater(result["after"]["flip_rate"], .85)
        self.assertEqual(self.cli("evaluate", self.model, self.test), result["after"])
        row = self.rows[-1]["b"]
        self.assertEqual(self.cli("predict", self.model, row["prompt"])["label"], row["label"])
        self.cli(*args, ok=False)

    def test_split(self):
        result = self.cli("train", self.train, "--out", self.model)
        self.assertEqual(result["test_pairs"], 24)
        self.assertEqual(result["train_pairs"], 96)

    def test_leakage_and_validation(self):
        row = self.rows[0]
        for bad in [row, dict(row, id="duplicate"), dict(row, id="same", b=row["a"]),
                    dict(row, id="wrong", family="other"),
                    dict(row, a=dict(row["a"], label=row["b"]["label"]),
                         b=dict(row["b"], label=row["a"]["label"])), None]:
            self.cli("train", self.train, "--test", self.write("bad", [bad]),
                     "--out", self.model, ok=False)
            self.assertFalse(self.model.exists())

    def test_bad_model_and_prompt(self):
        self.model.write_text('{"weights":[NaN]}')
        self.cli("evaluate", self.model, self.test, ok=False)
        self.model.unlink()
        self.cli("train", self.train, "--out", self.model)
        self.cli("predict", self.model, "arbitrary text", ok=False)

    def test_isolated_row_errors_and_bounds(self):
        row = self.rows[1]
        other = self.rows[3]
        side = next(s for s in (other["a"], other["b"]) if s["label"] != row["a"]["label"])
        for bad in (dict(row, b=side), dict(row, id=" "), dict(row, family="race"),
                    dict(row, a=dict(row["a"], label="maybe")), dict(row, b=[])):
            with self.assertRaises(ValueError):
                lab.read_pairs(self.write("invalid", [bad]))
        with self.assertRaises(ValueError):
            lab.parse("Start at 100. Add 2. Subtract 6. Is the result above 4?")
        self.train.write_bytes(b" " * (4 * 1024 * 1024 + 1))
        with self.assertRaisesRegex(ValueError, "4 MiB"):
            lab.read_pairs(self.train)

    def test_inverted_predictions(self):
        rows = self.rows[:12]
        model = lab.initialize(rows, random.Random(8))
        model["transform"] = [1, 0, 1]
        model["units"] = [[-1, -1, .5, 1]] * lab.WIDTH
        result = lab.evaluate(model, rows)
        self.assertEqual(result["both_right"], 0)
        self.assertEqual(result["flip_rate"], 1)


if __name__ == "__main__":
    unittest.main()
