# Distill Pets local text kit

Portable terminal tools for Mac, Linux and Windows. Extract the kit beside its
`examples.jsonl` and `memory.json`, then open a terminal in that directory.
Run `python bridge.py --help` to see the commands. Use `python3` on systems
where that is the Python 3 command, or `py -3` on Windows.

## Pick a workflow

- [Teacher CLI](TEACHERS.md) previews an API or executable request before sending it.
- [MLX-LM](MLX.md) trains on an Apple Silicon Mac.
- [Coach Prompt and Benchmark](GGUF.md) compare instructions on a local GGUF file.
- The Transformers instructions below train on compatible floating-point checkpoints.

A Dataset Garden export includes reviewed.jsonl for training and heldout.jsonl
for independent tests. Keep the holdout out of training and prompt development.
The generic release ZIP contains a sample, which you should replace with your own data.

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

## Supervised and preference fine-tuning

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
python bridge.py train --model ./base-model --output tuned-model --adapter full --examples reviewed.jsonl
```

- **SFT** applies cross-entropy to the assistant completion. A teacher's written
  responses can serve as labels for response distillation. Logit distillation
  would require teacher probability distributions.
- **LoRA** freezes the base checkpoint and trains low-rank matrices.
  **rsLoRA** changes the scaling with rank. **DoRA** trains a magnitude term
  alongside low-rank updates to direction. Layer and hardware compatibility
  depend on the selected model.
- **Full-weight fine-tuning** optimizes every model parameter, including the
  embeddings and all transformer layers. It uses FP32 weights and AdamW.
  Budget memory for model weights, gradients, optimizer state and activations,
  plus disk space for the complete output checkpoint. The output is a standalone
  Transformers directory with Safetensors weights, config and tokenizer.
- **DPO** uses both answers and their log probability ratio relative to the
  original model. Adapter training scores the reference with adapters disabled.
  Full-weight training scores it before the first optimizer step. The trainer
  evaluates the reference once per pair. Keep weak negatives, mislabeled pairs
  and ambiguous preferences out of the training file.

Pass `--validation held-out.jsonl` for a separate labeled set from fresh
prompts. The trainer checks normalized prompt overlap and reports validation
loss. It rejects sequences over the active limit instead of truncating answers.
Evaluate generated answers on unseen tasks before deployment. Each run writes
a new output directory with its weights, tokenizer and training report. Keep
that report with adapters for verified merge. Training uses small sequential
batches with optional `--accumulate` and saves the result at the end of the run.
[PEFT LoRA variants](https://huggingface.co/docs/peft/main/en/developer_guides/lora)
[DPO](https://huggingface.co/docs/trl/dpo_trainer)

### CUDA QLoRA

Use `--adapter qlora` on a single NVIDIA CUDA GPU. Start with the original
floating-point Transformers Safetensors checkpoint and install the optional
bitsandbytes package in the CUDA PyTorch environment. This runner quantizes
supported linear layers to NF4 with double quantization during loading,
freezes the base, and trains a LoRA adapter. Compute uses BF16 on GPUs with
native BF16 support and FP16 otherwise. bitsandbytes 0.48.2 provides CUDA
wheels for supported Linux and Windows systems. Check wheel, driver and GPU
compatibility for your system. [bitsandbytes installation](https://huggingface.co/docs/bitsandbytes/v0.48.2/installation)
[Transformers bitsandbytes guide](https://huggingface.co/docs/transformers/v4.56.2/quantization/bitsandbytes)

```sh
python -m pip install bitsandbytes==0.48.2
python bridge.py train --model ./base-model --examples reviewed.jsonl --validation held-out.jsonl --adapter qlora --device cuda --output qlora-adapter
python bridge.py merge --base ./base-model --adapter qlora-adapter --output qlora-merged
```

Dry runs validate options and file separation without probing CUDA or loading
model weights. The QLoRA training output is an adapter. The merge command
applies it to the exact original floating-point checkpoint and can run on CPU
without bitsandbytes. Evaluate the merged model separately, since its base
weights have different precision from the NF4 training model.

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
conversion can use that directory or the directory from full-weight training.
It requires a compatible architecture and a llama.cpp checkout with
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
training environment for tiny random CPU-only adapter and full-weight SFT and
DPO runs, merges and weight edits. Use `--cuda-qlora` in the CUDA environment
to exercise NF4 training and the CPU merge on a tiny model.
These fixtures verify the mechanics. Assess model quality on your own held-out
examples.

## Credits

[CartyChris](https://github.com/CartyChris) created and leads Distill Pets AI Studio.
Codex assisted with implementation.
