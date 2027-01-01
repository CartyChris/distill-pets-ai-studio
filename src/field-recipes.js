// Recipe cards for Memory banks. Kept apart from field-kits.js so the Python
// sources it bundles load only when someone downloads a kit.
const train = 'python bridge.py train --model ./base-model --output adapter --dry-run';
export const recipes = [
  {
    id: 'lora',
    name: 'LoRA the Explora',
    tag: 'Supervised fine-tuning',
    description:
      'Teach a small adapter from your question and answer pairs. Keep the original language model frozen and swap adapters for different skills.',
    needs:
      'Start with a trainable Transformers model and at least one pair. This command checks the plan before you train.',
    command: train,
  },
  {
    id: 'dora',
    name: 'DoRA the Sculptor',
    tag: 'DoRA and rsLoRA',
    description:
      'DoRA separates weight magnitude and direction. To try rank-stabilized scaling instead, swap dora for rslora. Compare both on fresh prompts.',
    needs:
      'Use supported layers in a compatible language model. Training consumes more memory than inference.',
    command: train + ' --adapter dora --rank 16',
  },
  {
    id: 'dpo',
    name: 'Pip’s picks',
    tag: 'Preference optimization',
    description:
      'Use direct preference optimization to favor a chosen answer over a rejected one. Bring in voted Chip lab comparisons or have a teacher draft contrasts for review.',
    needs:
      'Every row needs a distinct rejected answer. Use the preference-only file from the text kit for mixed banks.',
    command: train + ' --method dpo --examples preferences.jsonl',
  },
  {
    id: 'weights',
    name: 'The weight weaver',
    tag: 'Weight space programming',
    description:
      'Interpolate compatible checkpoints, or supply an anchor to add a scaled task vector. Keep your originals and test the new file on a held-out task.',
    needs:
      'Single-file floating-point Safetensors with matching model architecture, tokenizer and weight lineage. Never blend unrelated models or GGUF files.',
    command:
      'python bridge.py weights --base base.safetensors --source source.safetensors --base-config base.json --source-config source.json --scale 0.5 --output blend.safetensors',
  },
  {
    id: 'local',
    name: 'Campfire recall',
    tag: 'Ollama and GGUF',
    description:
      'Bring your notebook to a local model as reference context. No retraining is needed. For llama.cpp, use --backend gguf and a path to a chat GGUF file.',
    needs: 'Replace MODEL with an installed Ollama model name. For GGUF install llama-cpp-python first.',
    command:
      'python bridge.py infer --backend ollama --model MODEL --memory memory.json --prompt "Explain pollination."',
  },
  {
    id: 'merge',
    name: 'Pack the saddle',
    tag: 'Merge and export GGUF',
    description:
      'Merge an adapter with its original base, then convert a supported architecture to a portable GGUF file for llama.cpp or Ollama.',
    needs: 'Use the exact local base and llama.cpp’s converter environment. Keep the adapter for reuse.',
    command:
      'python bridge.py merge --base ./base-model --adapter adapter --output merged\npython bridge.py export-gguf --model merged --llama-cpp ./llama.cpp --output pet.gguf',
  },
  {
    id: 'image',
    name: 'Lightning lantern',
    image: true,
    tag: 'SDXL with LCM-LoRA',
    description:
      'Render a scene with a distilled latent consistency adapter. The image kit also offers standard SD 1.5 and SDXL generation and optional matching art adapters.',
    needs:
      'The dry run checks settings. Rendering needs Diffusers, weights and sufficient memory. The fast adapter is pretrained.',
    command:
      'python diffusion.py generate --profile sdxl-lcm --prompt "A tiny fox reading under a glowing fern" --dry-run',
  },
  {
    id: 'flux',
    name: 'Firefly express',
    image: true,
    tag: 'FLUX.1-schnell',
    description:
      'Try a few-step flow model for a different take on the same scene. Keep your seed and prompt fixed when comparing settings.',
    needs: 'Check access rights, model size and your hardware before a full run.',
    command:
      'python diffusion.py generate --profile flux-schnell --prompt "A tiny fox reading under a glowing fern" --dry-run',
  },
  {
    id: 'paint',
    name: 'Pocket painter',
    image: true,
    tag: 'Train an SDXL LoRA',
    description:
      'Use each response as a caption. Match it to a local image numbered by its row in examples.jsonl, such as images/1.png or images/2.jpg.',
    needs:
      'Supply your own licensed images. Dataset preparation runs locally. The full training step needs the supported GPU environment described in README.md.',
    command:
      'python diffusion.py prepare --examples examples.jsonl --images images --output dataset\npython diffusion.py train --dataset dataset --output lora --dry-run',
  },
];
