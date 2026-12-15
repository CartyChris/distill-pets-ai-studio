# Train a tiny pair classifier offline

Use Python 3.10 or newer. No packages, network, API keys or external weights are required.
Extract the files together and run these commands in that folder. Substitute the
actual training and test filenames if needed. On Windows use `py -3` for `python3`.

```sh
python3 pair_lab.py train train-pairs.jsonl --test heldout-pairs.jsonl --out model.json
python3 pair_lab.py evaluate model.json heldout-pairs.jsonl
python3 pair_lab.py predict model.json "Start at 9. Add 2. Subtract 6. Is the result above 4?"
python3 pair_lab.py predict model.json "Red starts at 9 and gains 2. Blue starts at 6 and gains 5. Is Red ahead?"
```

The reference answers above are yes and no. The classifier can make mistakes,
especially near a tie. Its `yes_score` is a sigmoid score, with no calibration guarantee.
A score above 0.5 predicts yes. Save each run to a fresh filename. The JSON model
stores the fitted input transform and neural weights. Only this Python model format
can be loaded here. The browser trainer uses a different input representation.

## Measure what changed

Training reports performance before and after learning on the same test pairs.
The baseline has randomized weights. Optimization runs for a fixed number of
epochs based on training size, with no test-based checkpoint selection.

- `accuracy` counts correct answers divided by the total number of questions.
- `both_right` counts pairs with two correct answers divided by all pairs.
- `flip_rate` counts pairs with two different predictions divided by all pairs.
  Reversing both correct answers would score 100% on flips and 0% on both right.

Keep the exported test file separate for comparable splits. If you omit `--test`,
training shuffles at least five input pairs and sets aside one fifth, rounded
down. `--seed` controls this shuffle, weight initialization and training order.
It defaults to 42. For a new experiment, keep a fresh final test set separate
from any examples used to tune the design. The standalone evaluate command
accepts any valid pair file and has no record of the original training prompts.

## Make your own examples

Use one UTF-8 JSON object per line. These two rows illustrate the exact templates.

```json
{"id":"b1","family":"balance","a":{"prompt":"Start at 9. Add 2. Subtract 6. Is the result above 4?","label":"yes"},"b":{"prompt":"Start at 9. Add 2. Subtract 6. Is the result above 5?","label":"no"}}
{"id":"r1","family":"race","a":{"prompt":"Red starts at 9 and gains 2. Blue starts at 6 and gains 5. Is Red ahead?","label":"no"},"b":{"prompt":"Red starts at 9 and gains 3. Blue starts at 6 and gains 5. Is Red ahead?","label":"yes"}}
```

Use integers from 0 through 99. Change exactly one number so the answer flips.
Either side may come first. Equal totals mean no. Training checks labels, unique
nonempty string IDs and unique prompts across the two files, including equivalent
zero-padded prompts. Each file accepts 1–4096 pairs up to 4 MiB. Different prompts
can still have identical numeric features.

## What the experiment teaches

Both templates encode the same comparison. For numbers x, y, z and w in reading
order, a hand-written parser supplies two signed differences, x − z and y − w.
The reference comparison is used to validate labels. Prediction only uses the
differences and learned model. A training-only whitening transform rescales
correlated features. Four tanh units and one output use 17 trainable parameters.
Each gradient step combines binary cross-entropy on both answers with a
half-weight logistic loss encouraging the yes answer to outrank the no answer.

This setup tests learning a decision boundary with substantial arithmetic
structure supplied by the parser. High scores on these templates give no evidence
of general language understanding or transfer to other reasoning tasks.
This is an independent classifier exercise. It neither implements a proprietary
training objective nor changes any language model. To add a template with the
same operand order and comparison, extend PATTERNS and add fixtures to
`test_pair_lab.py`. Run `python3 test_pair_lab.py` from the source folder.

[CartyChris](https://github.com/CartyChris) created and leads Distill Pets AI Studio.
Codex assisted with implementation.
