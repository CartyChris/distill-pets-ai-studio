# Dataset Garden

Teach a model one skill at a time. Start in **All views → Dataset Garden**.
The quick exercise below takes three questions about apple trees through a complete review. You can do it offline.

## Try a small batch

1. In **Seeds**, choose **Try an orchard lesson** to load three written practice pairs.
2. Read the answers. Choose **Train** on the first two and **Hold out** on the third. A held-out question gives you a way to test a model on something it never trained on. One test question is enough to learn the controls. Use a larger, representative set for real decisions.
3. In **Export**, choose a local workflow. Select **Download reviewed kit** and extract the ZIP. Read **START-HERE.md**. It has commands for the settings you picked. Training and inference run on your computer with your own compatible model.
4. In a terminal in that folder, run `python bridge.py inspect`. This reads your kit with Python 3.10 or newer. It requires no ML packages or paid provider. Use `python3` or `py -3` if needed.

![The three orchard examples after review](images/dataset-garden.png)

## Grow a dataset from your own sources

The stages draw on [NVIDIA NeMo Data Designer](https://github.com/NVIDIA-NeMo/DataDesigner). Distill Pets implements a small text workflow in JavaScript with its own sampler, validation and optional model judge. It runs independently of NeMo.

**Seeds.** Describe who the answers are for and what counts as a good answer. Paste source material, append notes from a memory bank, or load existing pairs. For cited online research, use **Memory banks → Make data**, check the research and draft requests individually, review the sources, and save the pairs. Use **Review its pairs** in the Garden to bring them across. A bank can stay private during this step.

**Plan.** Choose explanation, practical tasks or code. The sampler rotates task types and difficulty levels across one to eight assignments. Choose rejected alternatives if you want to train on preferences. Set specific review criteria, such as “Only mention varieties named in the source. State when information is missing.” A batch holds up to 60 examples. Split larger files before importing.

**Teacher.** Select a provider and enter a model ID offered by that service. Inspect the request, including source material and destination. Standard API presets support a direct request in live mode when the provider allows browser access. Credentials entered for a request stay out of workspace data and ZIPs. The OpenRouter preset can reuse your Settings key. Provider charges and terms apply. Never put a credential in a source, URL or model ID.

- For OpenAI-compatible or Anthropic-compatible servers with a custom endpoint, use the full endpoint URL and the terminal kit. Presets also cover OpenRouter, Google Gemini and NVIDIA NIM.
- For a discovered Ollama or Unsloth Studio model, choose **Local pet model** in the Mac app.
- For Claude Code, a trusted custom executable, or a provider that restricts browser requests, download the teacher kit. Extract it, follow [TEACHERS.md](../bridge/TEACHERS.md), and confirm the terminal preview using the displayed SHA-256 digest. Return the output file in the same Garden preview. The `--garden` flag includes the original prompt and settings so Studio can reject stale replies. Protect this file as you would the source data.

**Review.** Inspect factual claims and edit any mistakes. **Ask a reviewer** sends up to eight pending examples, the seed material and criteria to a teacher you choose. Preview that request separately. Scores and feedback are advisory. Editing clears the decision and score. Approve each example for training, reserve it for testing, or skip it. Importing a workspace backup puts Garden examples back into review.

**Export.** Keep near-duplicates, paraphrases and examples from the same source in one split. Automatic duplicate checks cannot detect every semantic overlap. Never add test questions or answers to source notes, prompt candidates or shared memory. The ZIP contains private data, including a review log. Check usage rights and redact sensitive information before sharing.

| File | Contents |
| --- | --- |
| reviewed.jsonl and examples.jsonl | The same approved training pairs. The second name supports existing bridge commands. |
| preferences.jsonl | Approved pairs with a rejected alternative. For DPO, each training example needs both answers. |
| heldout.jsonl | Separate test tasks and reference answers. Use a fresh set after you tune based on results. |
| review-log.json | Source labels, split, row index and optional reviewer feedback. |
| candidate.txt | Proposed system prompt. Optional original.txt and alternative.txt store the baseline and second proposal. |
| memory.json | Training examples only. Holdouts stay out of the exported memory bank. |

## Pick a local workflow

| Goal | Where to start |
| --- | --- |
| Train an adapter or complete checkpoint on Apple Silicon | [MLX-LM guide](../bridge/MLX.md) |
| Train LoRA, QLoRA, DoRA or full weights with Transformers | [Safetensors guide](../bridge/README.md) |
| Select a prompt on development examples and compare it on separate questions | [GGUF Coach Prompt](../bridge/GGUF.md) |
| Compare one fixed prompt with a baseline | [GGUF Benchmark](../bridge/GGUF.md) |

**Training.** Start with a compatible floating-point checkpoint, tokenizer and chat template. QLoRA makes a lower-precision training base. The Transformers QLoRA path requires CUDA and bitsandbytes. Full training updates all weights and needs substantially more memory. An adapter depends on its matching base. Select **Also save a standalone model** to include the merge or fusion step. Test the exported result independently.

**GGUF.** Put the original system instructions in the baseline field, or leave it empty to use the model template’s default. Coach can compare two proposals on development examples. Only the selected proposal and baseline go to the separate test set. Benchmark compares one fixed proposal. Both leave the GGUF weights unchanged. Use **Export → Compare GGUF results** to open the JSON report. Inspect completion counts before exact match and word overlap. A high overlap score alone cannot establish factual accuracy. The CLI keeps the candidate prompt for manual review.

**Changing GGUF weights.** Locate the matching original floating-point source checkpoint. Train it, merge the adapter if applicable, and convert the new standalone directory with llama.cpp. The app includes the optional conversion command when you select a standalone model. Check architecture support, preserve your original, and benchmark the converted model again. Quantization can affect results.

## Dataset health

The **Review** step scores the batch out of 100 and lists what it found. Choose **Show** beside a finding to see only the examples involved.

| Finding | What to do |
| --- | --- |
| Private detail | Replace keys, emails, card numbers or Social Security numbers with made-up values. |
| Test questions resemble training questions | Keep each similar group in training or held out, never both. |
| Similar questions, different answers | Check which answer is right. |
| Answers that stop mid-sentence, broken JSON, placeholders | Finish or repair the answer. |
| Repeated openings, refusals, mentions of being an AI | Keep them only when they are the lesson. |

The checks look for patterns. They cannot tell whether an answer is true, so a high score does not replace reading it. Skipped rows are ignored. **Download dataset only** adds the score and row numbers to `manifest.json`, without any example text.
