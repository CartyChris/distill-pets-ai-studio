# Train a text model on Apple Silicon

Use a local causal instruction checkpoint with floating-point Safetensors, a
model architecture supported by MLX-LM, and a tokenizer with a chat template.
The model directory needs `config.json`, `tokenizer_config.json`, the
tokenizer’s vocabulary files, and weights named `model*.safetensors`. QLoRA
creates its own quantized copy of this input.

On Apple Silicon macOS, run the commands below in the extracted text kit or
the repository’s `bridge` directory. Use native arm64 Python 3.10 or later.

```sh
python3 -m venv .venv-mlx
.venv-mlx/bin/python -m pip install -r requirements-mlx.txt
```

Export examples to a UTF-8 JSONL file and review the answers. Each line needs
a nonempty `prompt` and `response`. The optional `system` field becomes a
system message. For rows with a preference pair, training uses the preferred
response. The loss covers the assistant completion, including its end
tokens when the template supplies them.

```json
{"prompt":"What is a watershed?","response":"A watershed is the land area that drains to a common outlet."}
```

Use a fresh output path for each run. A dry run validates the local inputs
and prints the command plan without loading model weights, importing MLX
or creating the output directory. It also runs on Windows and Linux.

```sh
python mlx_train.py --model ./base-model --method lora --examples reviewed.jsonl --output trained --dry-run
.venv-mlx/bin/python mlx_train.py --model ./base-model --method lora --examples reviewed.jsonl --output trained
```

| Method | Trainable parameters | Output |
| --- | --- | --- |
| `lora` | Low-rank updates on supported layers of the floating-point base | `adapter/` |
| `dora` | Low-rank direction updates and learned magnitudes | `adapter/` |
| `qlora` | Low-rank updates on a frozen affine 4-bit MLX base | `adapter/` and `base-4bit/` |
| `full` | All model parameters, including embeddings and output weights | `model/` |

Use `--standalone` with LoRA, DoRA or QLoRA to also save a self-contained MLX
checkpoint at `model/`. QLoRA fuses against the matching 4-bit base and
dequantizes the result to floating point. The training base’s quantization
error carries into the fused weights. Full fine-tuning always saves a
standalone checkpoint and can use substantially more memory and disk.
[MLX-LM training and fusion](https://github.com/ml-explore/mlx-lm/blob/v0.31.3/mlx_lm/LORA.md)

The wrapper defaults to 100 iterations, batch size 1, learning rate
`1e-5`, and a 512-token sequence limit. Adjust these with `--iters`,
`--batch-size`, `--learning-rate`, and `--max-seq-length`. During
training, overlong sequences and chat templates that produce misaligned
assistant tokens fail validation. Training uses local weights and examples.

```sh
.venv-mlx/bin/python mlx_train.py --model ./base-model --method qlora --examples reviewed.jsonl --output quant-trained --standalone
.venv-mlx/bin/python mlx_train.py --model ./base-model --method full --examples reviewed.jsonl --output full-trained --iters 10
```

For adapter inference, pass the original floating checkpoint for LoRA
or DoRA, and the saved `base-4bit/` checkpoint for QLoRA. Give the model
fresh prompts to evaluate how it generalizes after training.

```sh
.venv-mlx/bin/python -m mlx_lm generate --model ./base-model --adapter-path trained/adapter --prompt "Explain a river basin."
.venv-mlx/bin/python -m mlx_lm generate --model quant-trained/model --prompt "Explain a river basin."
```

Run `python test_mlx.py` for standard-library tests of the command plans
and validation. Run `.venv-mlx/bin/python test_mlx.py --mlx` on Apple Silicon
to train each method for one iteration on a tiny local fixture and reload
the resulting weights.

## Credits

[CartyChris](https://github.com/CartyChris) created and leads Distill Pets AI Studio.
Codex assisted with implementation.
