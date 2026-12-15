"""Train and evaluate a tiny paired arithmetic classifier offline on CPU."""
import argparse
import json
import math
from pathlib import Path
import random
import re
import sys

SCHEMA = "distill-pets.pair-net.v1"
WIDTH = 4
PATTERNS = {
    "balance": r"Start at (\d{1,2})\. Add (\d{1,2})\. Subtract (\d{1,2})\. Is the result above (\d{1,2})\?",
    "race": r"Red starts at (\d{1,2}) and gains (\d{1,2})\. Blue starts at (\d{1,2}) and gains (\d{1,2})\. Is Red ahead\?",
}


def parse(prompt):
    if isinstance(prompt, str):
        for family, pattern in PATTERNS.items():
            match = re.fullmatch(pattern, prompt, re.ASCII)
            if match:
                return family, tuple(map(int, match.groups()))
    raise ValueError("Expected a balance or race prompt with numbers from 0 to 99.")


def answer(numbers):
    """Reference used only to reject incorrect labels."""
    x, y, z, w = numbers
    return "yes" if x + y > z + w else "no"


def read_text(path):
    with Path(path).open("rb") as stream:
        raw = stream.read(4 * 1024 * 1024 + 1)
    if len(raw) > 4 * 1024 * 1024:
        raise ValueError("Input exceeds 4 MiB.")
    return raw.decode("utf-8-sig")


def unique(items):
    obj = dict(items)
    if len(obj) != len(items):
        raise ValueError("Duplicate JSON key.")
    return obj


def check_split(train, test):
    ids, seen = set(), set()
    for row in [*train, *test]:
        if row["id"] in ids:
            raise ValueError("Repeated pair ID within or across files.")
        ids.add(row["id"])
        for key in ("a", "b"):
            item = parse(row[key]["prompt"])
            if item in seen:
                raise ValueError("Repeated prompt within or across files.")
            seen.add(item)


def read_pairs(path):
    pairs = []
    for number, line in enumerate(read_text(path).splitlines(), 1):
        if not line.strip():
            continue
        if len(pairs) >= 4096:
            raise ValueError("Maximum 4096 pairs per file.")
        try:
            row = json.loads(line, object_pairs_hook=unique)
            if not isinstance(row, dict) or not isinstance(row.get("id"), str) or not row["id"].strip():
                raise ValueError("Expected a pair with a nonempty string ID.")
            inputs = []
            for key in ("a", "b"):
                side = row.get(key)
                if not isinstance(side, dict):
                    raise ValueError("Each pair needs a and b objects.")
                family, numbers = parse(side.get("prompt"))
                if family != row.get("family") or side.get("label") != answer(numbers):
                    raise ValueError("Family or yes/no label does not match prompt.")
                inputs.append(numbers)
            if row["a"]["label"] == row["b"]["label"] or sum(a != b for a, b in zip(*inputs)) != 1:
                raise ValueError("Change one number and reverse the answer.")
            pairs.append(row)
        except ValueError as exc:
            raise ValueError(f"Line {number}: {exc}") from exc
    if not pairs:
        raise ValueError("Expected at least one pair.")
    check_split(pairs, [])
    return pairs


def features(prompt):
    _, (x, y, z, w) = parse(prompt)
    return x - z, y - w


def initialize(train, rng):
    # Regularized Cholesky whitening. Near ties can make the two gaps
    # highly correlated. Fit the transform exclusively on training inputs.
    gaps = [features(row[k]["prompt"]) for row in train for k in ("a", "b")]
    n = len(gaps)
    scale = math.sqrt(1 + sum(x*x for x, y in gaps) / n)
    slope = sum(x*y for x, y in gaps) / n / scale**2
    residual = math.sqrt(1 + sum((y - slope*x)**2 for x, y in gaps) / n)
    weights = [[rng.uniform(-.5, .5), rng.uniform(-.5, .5), 0., rng.uniform(-.5, .5)]
               for _ in range(WIDTH)]
    return dict(schema=SCHEMA, transform=[scale, slope, residual], units=weights, bias=0.)


def load(path):
    model = json.loads(read_text(path), object_pairs_hook=unique)

    def scalar(x):
        return type(x) in (int, float) and -10000 <= x <= 10000

    def vector(v, length):
        return isinstance(v, list) and len(v) == length and all(map(scalar, v))

    if not (isinstance(model, dict) and model.get("schema") == SCHEMA
            and scalar(model.get("bias")) and vector(model.get("transform"), 3)
            and min(model["transform"][::2]) >= 1
            and isinstance(model.get("units"), list) and len(model["units"]) == WIDTH
            and all(vector(u, 4) for u in model["units"])):
        raise ValueError("Invalid pair model.")
    return model


def forward(model, gaps):
    x, y = gaps
    scale, slope, residual = model["transform"]
    x, y = x / scale, (y - slope*x) / residual
    units = model["units"]
    hidden = [math.tanh(a*x + b*y + c) for a, b, c, _ in units]
    score = model["bias"] + sum(h*u[3] for h, u in zip(hidden, units))
    return score, x, y, hidden


def sigmoid(z):
    return .5 + .5 * math.tanh(z / 2)


def predict(model, prompt):
    score = forward(model, features(prompt))[0]
    return {"label": "yes" if score > 0 else "no", "yes_score": sigmoid(score)}


def fit(model, train, rng):
    pairs = []
    for row in train:
        yes, no = sorted((row["a"], row["b"]), key=lambda s: s["label"], reverse=True)
        pairs.append((features(yes["prompt"]), features(no["prompt"])))
    epochs = min(100, max(8, 8000 // len(train)))
    for epoch in range(epochs):
        rng.shuffle(pairs)
        rate = .08 * (1 - .95 * epoch / epochs)
        for positive, negative in pairs:
            p, x, y, hp = forward(model, positive)
            q, r, s, hq = forward(model, negative)
            # BCE on each side + half-weight logistic ranking loss on p - q.
            rank = .5 * sigmoid(q - p)
            dp, dq = sigmoid(p) - 1 - rank, sigmoid(q) + rank
            model["bias"] -= rate * (dp + dq)
            for u, h, k in zip(model["units"], hp, hq):
                a = dp * u[3] * (1 - h*h)
                b = dq * u[3] * (1 - k*k)
                u[0] -= rate * (a*x + b*r)
                u[1] -= rate * (a*y + b*s)
                u[2] -= rate * (a + b)
                u[3] -= rate * (dp*h + dq*k)
    return epochs


def evaluate(model, rows):
    correct = both = flips = 0
    for row in rows:
        a, b = row["a"], row["b"]
        pa, pb = (predict(model, side["prompt"])["label"] for side in (a, b))
        hits = (pa == a["label"]) + (pb == b["label"])
        correct += hits
        both += hits == 2
        flips += pa != pb
    n = len(rows)
    return dict(pairs=n, accuracy=correct / (2*n), both_right=both/n, flip_rate=flips/n)


def train_model(args):
    rng = random.Random(args.seed)
    train = read_pairs(args.data)
    if args.test:
        test = read_pairs(args.test)
        check_split(train, test)
    else:
        if len(train) < 5:
            raise ValueError("Supply --test or use at least five pairs.")
        rng.shuffle(train)
        count = len(train) // 5
        train, test = train[count:], train[:count]
    model = initialize(train, rng)
    before = evaluate(model, test)
    epochs = fit(model, train, rng)
    after = evaluate(model, test)
    payload = json.dumps(model, allow_nan=False, indent=2)
    with args.out.open("x", encoding="utf8") as stream:
        stream.write(payload + "\n")
    return dict(seed=args.seed, epochs=epochs, train_pairs=len(train), test_pairs=len(test),
                before=before, after=after)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(required=True)
    train = commands.add_parser("train")
    train.add_argument("data", type=Path)
    train.add_argument("--test", type=Path)
    train.add_argument("--seed", type=int, default=42)
    train.add_argument("--out", type=Path, required=True)
    train.set_defaults(run=train_model)
    score = commands.add_parser("evaluate")
    score.add_argument("model")
    score.add_argument("data")
    score.set_defaults(run=lambda a: evaluate(load(a.model), read_pairs(a.data)))
    infer = commands.add_parser("predict")
    infer.add_argument("model")
    infer.add_argument("prompt")
    infer.set_defaults(run=lambda a: predict(load(a.model), a.prompt))
    args = parser.parse_args(argv)
    try:
        print(json.dumps(args.run(args), indent=2))
    except (ValueError, OSError, RecursionError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
