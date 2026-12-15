# A local GPT-2 lesson with disappearing hints

Use this optional experiment to fine-tune a small language model on the two
[paired arithmetic templates](PAIRS.md). [CartyChris](https://github.com/CartyChris)
created and leads Distill Pets AI Studio. Codex assisted with implementation.

## Validate first

From the bridge directory, put your two exported files in a folder named
`lesson-data` as `train-pairs.jsonl` and `heldout-pairs.jsonl`. Keep the split
intact. With Python 3.10 or newer, run

```sh
python latent_lesson.py --data ./lesson-data
```

This default dry run uses only the standard library and writes nothing. It
checks labels, one-number edits, unique IDs and unique parsed prompts across
both files. It reports the pair counts and planned optimizer updates. It
doesn't load weights, test tokenization or estimate hardware capacity.

## Train and reload

Use the [bridge Python environment](README.md#supervised-and-preference-fine-tuning)
with PyTorch and `requirements.txt`. Supply a trusted, local, full GPT-2
checkpoint in `tiny-gpt2` with config.json, floating-point model safetensors
and its GPT-2 tokenizer. Use weights and data you have permission to train.
The runner uses local files only and disables custom model code.

```sh
python latent_lesson.py --data ./lesson-data --train --model ./tiny-gpt2 --out ./lesson-run
python latent_lesson.py --data ./lesson-data --evaluate ./lesson-run
```

Start small. Each question uses five backbone passes with a differentiable
history during training. Full float32 training updates every weight and
requires space for AdamW state, gradients, activations and a complete saved
model. CPU is the default. You can request `--device cuda` or `--device mps`
on a compatible system. Device support and numerical results can vary.

Choose a fresh output directory. It contains a full Transformers checkpoint,
tokenizer, `readout.safetensors` and `lesson.json`. Keep these together.
Evaluation verifies a digest of both parsed files in their original row order.
Use the lesson runner to restore the readout and feedback loop. Standard
Transformers generation alone omits both. There is no optimizer resume.

## What the scores mean

Both evaluations use the binary readout on held-out questions without hints.
The initial readout is random, so its score doesn't measure the base model's
ability to generate text. `accuracy` measures individual answers. `both_right`
requires two correct answers per edited pair. `flip_rate` merely detects
changed predictions and can reward two wrong answers. Held-out rows never
drive updates or checkpoint selection. A good result on these closely related
templates cannot establish general reasoning or the benefit of staging.

## How the lesson works

The three passes supply two arithmetic steps, then just the first step, then
the question alone. For example, the first pass adds `9+2=11. 11-6=5.` to
a balance question. For races the two steps give each team's total. Each
question ends with an answer cue. The model feeds its last hidden vector
back as the next input embedding four times. Gradients flow through these
steps. A two-layer GELU classifier reads the final state. The loss adds
binary classification cross-entropy to mean causal cross-entropy on the
answer tokens, including the first token. Hints are supplied as inputs.
Each pass shuffles the training sides and resets AdamW at 0.00003 with
gradient norm clipping at 1. The random seed is 42.

This independent exercise draws on Sophontic AI's [Paper 14 §6.7](https://github.com/SophonticAI/Geometric-Reasoner-124M/blob/main/manuscripts/14.%20Oracle-Driven%20Progressive%20Latent%20Internalisation.md)
and [Paper 9](https://github.com/SophonticAI/Geometric-Reasoner-124M/blob/main/manuscripts/9.%20AR_LATENT_OPEN_GENERATION.md).
We use our own hints, schedule, data and standard losses. The experiment
omits their proprietary objective, warm-start model and anchor replay.
It makes no claim to reproduce their benchmark scores.

Run `python test_latent_lesson.py` in the source checkout for validation
tests. With bridge dependencies installed, the suite also creates a tiny
random GPT-2 and tests gradient flow, causal isolation, training and reload.
