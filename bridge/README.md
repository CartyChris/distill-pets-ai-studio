# Distill Pets local text kit

Portable terminal tools for Mac, Linux and Windows. Extract the kit beside its
`examples.jsonl` and `memory.json`, then open a terminal in that directory.
Run `python bridge.py --help` to see the commands. Use `python3` on systems
where that is the Python 3 command, or `py -3` on Windows.

## Quick checks

Python 3.10 or later can inspect the kit and plan training without installing ML
packages or downloading a model. The `inspect` report counts supervised rows,
preference pairs and memory entries.

```sh
python bridge.py inspect
python bridge.py train --model ./base-model --output adapter --dry-run
```

Each UTF-8 JSONL line needs a `prompt` and a preferred `response`. A preference
pair also needs a different `rejected` answer. Rows can include an optional
`system` instruction for the model's chat template. Inspect teacher-generated
answers, negatives and source rights before using them. A notes-only bank may
have zero training rows and can still supply reference context for inference.

## Supervised and preference adapters

Create a virtual environment. The following commands also install the training
and weight-editing dependencies. If you need a particular CPU/CUDA build,
install PyTorch into that environment using the command for your OS and
hardware before installing the remaining requirements.
[PyTorch installation](https://pytorch.org/get-started/locally/)

**macOS and Linux**

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
```

**Windows PowerShell**

```powershell
py -3 -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Use the environment's Python for the remaining commands. Supply a causal
instruction model with a fast tokenizer, chat template and unquantized
Safetensors weights. Start with a small model and short sequences. The runner
selects CUDA, Metal MPS or CPU automatically when available. To choose
explicitly, pass `--device cpu`, `--device mps` or `--device cuda`. A
downloadable Hugging Face checkpoint needs its full commit hash as `--revision`.
An installed GGUF or an Ollama model tag is an inference input. Get the original
trainable checkpoint for LoRA or weight edits.

```sh
python bridge.py train --model ./base-model --output adapter
python bridge.py train --model ./base-model --output dora --adapter dora
python bridge.py train --model ./base-model --output preference --adapter rslora --method dpo --examples preferences.jsonl
```

- **SFT** applies cross-entropy to the assistant completion. A teacher's written
  responses can serve as labels for response distillation. Logit distillation
  would require teacher probability distributions.
- **LoRA** freezes the base checkpoint and trains low-rank matrices.
  **rsLoRA** changes the scaling with rank. **DoRA** trains a magnitude term
  alongside low-rank updates to direction. Layer and hardware compatibility
  depend on the selected model.
- **DPO** uses both answers and their log probability ratio from the frozen,
  adapter-disabled base. The trainer evaluates the reference once per pair.
  Keep weak negatives, mislabeled pairs and ambiguous preferences out of the
  training file.

Pass `--validation held-out.jsonl` for a separate labeled set from fresh
prompts. The trainer checks normalized prompt overlap and reports validation
loss. It rejects sequences over the active limit instead of truncating answers.
Evaluate generated answers on unseen tasks before deciding whether to deploy
an adapter. Each run writes a new output directory with the adapter, tokenizer
and a training report. Keep that report with the adapter for verified merge.
Training uses small sequential batches with optional `--accumulate` and saves
the finished adapter at the end of the run.
[PEFT LoRA variants](https://huggingface.co/docs/peft/main/en/developer_guides/lora)
[DPO](https://huggingface.co/docs/trl/dpo_trainer)

## Local chat with memory and chips

Supply a model from `ollama list` to the Ollama backend, with Ollama running on
its default local port. The bridge checks model metadata before sending the
prompt and refuses cloud aliases. For a local-only Ollama installation, enable
`OLLAMA_NO_CLOUD=1` in the Ollama process environment. For a standalone GGUF,
install `llama-cpp-python` in your environment and pass the file path. Choose
an instruction GGUF with chat template metadata or pass a matching
`--chat-format`. Wheel and build requirements vary by platform and GPU.
[Ollama FAQ](https://docs.ollama.com/faq)
[llama-cpp-python installation](https://github.com/abetlen/llama-cpp-python#installation)

```sh
python bridge.py infer --backend ollama --model YOUR_LOCAL_MODEL --memory memory.json --prompt "Explain pollination."
python bridge.py infer --backend gguf --model pet.gguf --memory memory.json --prompt "Explain pollination."
python bridge.py infer --backend ollama --model YOUR_LOCAL_MODEL --system-file chip.txt --prompt "Explain pollination."
```

Memory matches rank by prompt words, with title matches counting more. The
bridge adds matching records to the user message within a conservative context
budget. Use `--memory-entries` and `--context` to adjust the cap. The chip file
is optional, goes in the system message and should contain instructions you
reviewed. Check your model's template supports the system role when using a
chip. Both options affect inference context only. Use `--prompt-file question.txt`
to avoid shell quoting for longer prompts.

## Verified merge and GGUF

Merge a bridge-trained adapter against its original base. The bridge checks
SHA-256 fingerprints of the base files and adapter weights/config before
merging. Results are written to a fresh Transformers directory. GGUF
conversion requires a compatible architecture and a llama.cpp checkout with
its converter dependencies installed. A separate converter environment can
be selected with `--converter-python`. The bridge supports `f16` (default),
`f32`, `bf16` and `q8_0` export. Other quantization types can use the
upstream `llama-quantize` tool with the exported file.
[llama.cpp conversion and quantization](https://github.com/ggml-org/llama.cpp/tree/master/tools/quantize)

```sh
python bridge.py merge --base ./base-model --adapter adapter --output merged
python bridge.py export-gguf --model merged --llama-cpp ./llama.cpp --output pet.gguf
```

For Ollama, make a `Modelfile` alongside `pet.gguf` containing one line,
`FROM ./pet.gguf`, then run:

```sh
ollama create my-pet -f Modelfile
python bridge.py infer --backend ollama --model my-pet --prompt "Explain pollination."
```

If the model expects a specific chat template, review its model documentation
and check the template Ollama uses before trusting generation results.
[Ollama model imports](https://docs.ollama.com/import)

## Weight space programming

Use full single-file, unquantized checkpoints from the same model lineage and
tokenizer. Checkpoint configurations, tensor names, shapes and dtypes must
match. The bridge also compares tokenizer assets when available beside the
configs, rejects nonfinite values and preserves matching integer buffers. These
checks establish file compatibility. Confirm common lineage yourself and
evaluate the resulting checkpoint on tasks you care about. Weight arithmetic
uses CPU RAM for the output tensors and disk space for the staged write.

Interpolate halfway from base to source:

```sh
python bridge.py weights --base base/model.safetensors --base-config base/config.json --source tuned/model.safetensors --source-config tuned/config.json --scale 0.5 --output blend.safetensors
```

To add the task vector `source - anchor` to a compatible base, also supply
`--anchor original/model.safetensors --anchor-config original/config.json`.
Negative scales subtract the direction. To use the result, copy the base model
directory and replace its original single weight file with the new one under
the filename the loader expects. Keep the config and tokenizer from the
compatible base. Test the copy before exporting it to GGUF.

## Verification

`python check_bridge.py` exercises example and memory parsing, failure paths
and the Ollama HTTP request using a loopback test server. Add `--ml` in the
training environment for tiny random CPU-only SFT, DPO, merges and weight edits.
These fixtures verify the mechanics. Assess model quality on your own held-out
examples.

## Credits

[CartyChris](https://github.com/CartyChris) created and leads Distill Pets AI Studio.
Codex assisted with implementation.
