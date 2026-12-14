# Distill Pets local diffusion kit

Created by [CartyChris](https://github.com/CartyChris), creator and product lead of Distill Pets AI Studio. Implementation assistance by Codex.

Generate PNGs locally with Stable Diffusion 1.5, SDXL, SDXL with four-step LCM-LoRA, or FLUX.1-schnell. You can also pair captions with your own images and launch the official SDXL image LoRA trainer. The browser download contains Python source. Model weights download on the first full generation or training run and stay in your local Hugging Face cache.

## Run your first plan

Extract the kit, open a terminal in the extracted folder, and use Python 3.12. If your system uses `python3` or the Windows `py` launcher, substitute it for `python` until you activate the virtual environment.

```sh
python diffusion.py generate --profile sdxl-lcm --prompt "a tiny paper fox" --dry-run
```

A generation dry run prints the chosen pipeline, model revision, adapter weights, seed, and output path. Both dry runs work with standard-library Python and perform no downloads or writes. They check arguments and file layout without checking GPU availability, model access, or LoRA tensors.

Create an isolated environment:

```sh
python -m venv .venv
```

Activate it with `source .venv/bin/activate` on macOS or Linux, or `.venv\Scripts\Activate.ps1` in PowerShell. In Windows Command Prompt use `.venv\Scripts\activate.bat`. Install **PyTorch and torchvision** using the command for your platform from PyTorch’s installer, then install the kit requirements. The kit was developed with PyTorch 2.9.1 and torchvision 0.24.1. [PyTorch installer](https://pytorch.org/get-started/locally/)

```sh
python -m pip install -r requirements.txt
python diffusion.py generate --profile sd15 --prompt "a tiny paper fox" --output outputs/fox.png
```

## Choose a generation profile

| Profile | Defaults | Checkpoint and hardware |
| --- | --- | --- |
| `sd15` | 512 × 512, 25 steps | Start here for CPU or smaller GPUs. CPU generation can take minutes. [SD 1.5](https://huggingface.co/stable-diffusion-v1-5/stable-diffusion-v1-5) |
| `sdxl` | 1024 × 1024, 25 steps | Full SDXL sampling. Try `--offload model` on CUDA if the weights do not fit. [SDXL base](https://huggingface.co/stabilityai/stable-diffusion-xl-base-1.0) |
| `sdxl-lcm` | 1024 × 1024, 4 steps | SDXL base plus the published LCM-LoRA and its scheduler. The supported 2–8 steps cut denoiser calls. The SDXL base still has to fit in memory. [LCM-LoRA](https://huggingface.co/latent-consistency/lcm-lora-sdxl) |
| `flux-schnell` | 1024 × 1024, 4 steps | A separate, timestep-distilled FLUX architecture. Plan for tens of GB of cache and substantial RAM or VRAM. On CUDA this kit uses native bfloat16. [FLUX.1-schnell](https://huggingface.co/black-forest-labs/FLUX.1-schnell) · [Diffusers pipeline](https://huggingface.co/docs/diffusers/en/api/pipelines/flux) |

```sh
python diffusion.py generate --profile sdxl-lcm --prompt "a tiny paper fox" --output outputs/fox-fast.png
python diffusion.py generate --profile flux-schnell --prompt "a tiny paper fox" --offload model --output outputs/fox-flux.png
```

For FLUX, open the checkpoint page, accept the access terms, then run `hf auth login` in your terminal. The first run needs internet access. Add `--offline` on subsequent runs to use only cached files. Hub cache requirements can vary by precision and profile. Review each model and adapter’s license for your intended use. [Gated model access](https://huggingface.co/docs/hub/en/models-gated) · [Hub cache](https://huggingface.co/docs/huggingface_hub/en/guides/manage-cache)

`--device auto` checks CUDA, Apple Silicon MPS, then CPU. Override with `--device cuda`, `--device mps`, or `--device cpu`. This kit uses fp16 for Stable Diffusion on CUDA and float32 on MPS and CPU. Unquantized FLUX on CPU or MPS has high memory and runtime requirements. CUDA `--offload model` keeps inactive components in system RAM. `--offload sequential` saves more VRAM at the cost of additional transfers. Use `--width` and `--height` to reduce latent memory. Dimensions must be multiples of eight for SD and SDXL and 16 for FLUX. Result reproducibility can vary across hosts and devices even with the same `--seed`. [Diffusers memory guide](https://huggingface.co/docs/diffusers/en/optimization/memory)

To use an adapter, supply a local `.safetensors` LoRA built for the selected pipeline and base checkpoint. SD 1.5, SDXL and FLUX adapter tensors differ. FLUX adapters can also be specific to schnell or dev. For an SDXL style adapter, start at `--lora-scale 0.8`. The `sdxl-lcm` profile can layer one compatible SDXL style adapter over LCM-LoRA. Render a sample first to check the combination. [Diffusers adapter guide](https://huggingface.co/docs/diffusers/en/tutorials/using_peft_for_inference)

```sh
python diffusion.py generate --profile sdxl --prompt "a tiny paper fox" --lora my-style.safetensors --lora-scale 0.8 --output outputs/fox-style.png
```

## Prepare an image LoRA dataset

Save a local UTF-8 `examples.jsonl` and put your images in a folder called `images`. Each row needs `prompt` and `response` text. The default caption comes from `response`. Edit it to directly describe the paired image. Use `--caption-field prompt` when your descriptions are in `prompt`.

```jsonl
{"prompt":"Describe the reference image","response":"paper fox wearing a green scarf, folded cream paper"}
{"prompt":"Describe the reference image","response":"paper fox wearing a blue scarf, soft window light","image":"fox-blue.jpg"}
```

The first row in this example matches `images/1.png` and the second matches `images/fox-blue.jpg`. Without an `image` field, names follow the one-based order of nonblank rows. Use still PNG, JPEG, or WebP files. A text-only example needs a paired image and caption before it can be used here. Use images and captions you have permission to train on.

```sh
python diffusion.py prepare --examples examples.jsonl --images images --output dataset
python diffusion.py train --dataset dataset --output lora --dry-run
```

Preparation only needs Pillow (`python -m pip install Pillow`). It decodes the images and copies them into a fresh folder with `metadata.jsonl` mapping image filenames to captions. Your source files stay in place. The trainer reads Hugging Face’s ImageFolder format locally. [ImageFolder metadata](https://huggingface.co/docs/datasets/en/image_dataset)

## Train and reuse an SDXL adapter

This launcher is for one CUDA GPU. Install the full requirements and plan for more VRAM than inference. A starting trial is 512px and a short run. The native 1024px setting can need a 24 GB or larger GPU depending on the training setup. Output quality depends on the captioned images and training settings. Try fresh prompts before relying on the result. The trainer resizes and center-crops images.

```sh
python diffusion.py train --dataset dataset --output lora-trial --resolution 512 --steps 20
python diffusion.py generate --profile sdxl --prompt "a tiny paper fox" --lora lora-trial/pytorch_lora_weights.safetensors --output outputs/fox-trained.png
```

The launcher fetches the official Diffusers SDXL trainer from a pinned revision and checks its SHA-256 before executing it. It saves adapter weights, local TensorBoard logs, a copy of the training plan, and periodic checkpoints according to `--checkpoint-every`. Use a new output directory for another run. Training updates the image adapter from supplied captions and images. Few-step acceleration in the generation profiles comes from the published distilled weights. [Pinned trainer source](https://github.com/huggingface/diffusers/blob/423ab90580b2847998591669b8326f47b6d14d8b/examples/text_to_image/train_text_to_image_lora_sdxl.py) · [SDXL training guide](https://huggingface.co/docs/diffusers/en/training/sdxl)

Run `python -m unittest -v` from this folder to check CLI validation, dry runs, dataset preparation and trainer source integrity. Full-size model generation and CUDA training require the corresponding weights and hardware.
