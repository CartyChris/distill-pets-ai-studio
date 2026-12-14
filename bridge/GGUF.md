# Compare and coach a local GGUF

`gguf_coach.py` compares system instructions on a local, instruction-tuned
GGUF. Install `llama-cpp-python` for your platform. The script opens the GGUF
for inference using the model's chat template. Supply `--chat-format` if your
model requires an explicit format. The template needs to support system
messages. CPU is the default. [Installation options](https://github.com/abetlen/llama-cpp-python#installation)

Prepare two UTF-8 JSONL files with reviewed, representative examples. Each
line supplies a `prompt` and expected `response`.

```jsonl
{"prompt":"What is the capital of France?","response":"Paris"}
```

Use `--examples` for the prompts you use to develop candidate instructions.
Reserve `--held-out` for fresh tasks with comparable difficulty, including
edge cases. Keep those tasks and answers out of prompt development. The
script checks normalized duplicate and overlapping prompts and rejects
complete held-out prompts found in system instructions. Review the split
yourself for paraphrases, shared source material, and answer leakage. Only
the current user prompt and its system instructions go to the model.

```sh
python gguf_coach.py coach --model ./model.gguf --examples reviewed.jsonl \
  --held-out heldout.jsonl --prompt-file concise.txt --candidate structured.txt \
  --original-prompt-file original.txt --output coach-report.json

python gguf_coach.py benchmark --model ./model.gguf --examples reviewed.jsonl \
  --held-out heldout.jsonl --prompt-file concise.txt --output benchmark-report.json
```

Without `--original-prompt-file`, the original run starts with just the user
message and uses any baseline instructions the template adds. Each `--candidate`
adds an alternative in coach mode. The coach chooses among candidates using
development results in order of completed rows, exact match, numerical match,
and lexical F1. File order breaks ties. The original and the selected
candidate then run once on each held-out example. Benchmark mode evaluates one
fixed candidate on both splits. Once you use held-out feedback to revise your
instructions, reserve a fresh held-out set for the next comparison.

The report includes input fingerprints, generation settings, runtime version,
paired exact-match results, and separate measurements for both splits. Exact
match uses Unicode NFKC and collapsed whitespace and preserves case and
punctuation. Numerical match compares decimal values in order on rows with
numbers in the reference. It does not interpret units. Lexical F1 measures
case-insensitive word overlap and counts repeated words. These metrics measure
agreement with the reviewed references. Include manual review when factual
accuracy or multiple valid phrasings matter.

Latency covers local completion calls, including prompt processing. Model
loading and prompt-overflow rejections are excluded. The report counts output
length limits, prompts exceeding the context window, and unfinished or empty
results. Such rows receive zero credit in applicable accuracy metrics. A
comparison with affected original or selected candidate rows is marked
`incomplete`. `--context`, `--max-tokens`, `--threads`, `--gpu-layers`, and
`--seed` control both variants. Model, backend, and hardware affect latency.

`coach` saves the selected prompt as UTF-8 text at `coach-report.prompt.txt`
by default. Use `--saved-prompt` to choose a different path. The saved copy
records what was tested and requires manual review before adoption, even if
its development scores were highest. You can supply it to `bridge.py infer`
as `--system-file coach-report.prompt.txt`. GGUF weights remain read-only
throughout. Output paths must be new. `--dry-run` writes an input-validation
report without loading weights or writing a prompt copy.

Run the offline checks with `python -m unittest discover -s bridge -p test_gguf.py`
from the repository root.
