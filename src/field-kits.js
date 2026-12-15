import { strToU8, zipSync } from 'fflate';
import { exportMemoryBank } from './memory-engine.js';
import bridge from '../bridge/bridge.py?raw';
import common from '../bridge/bridge_common.py?raw';
import training from '../bridge/bridge_training.py?raw';
import weights from '../bridge/bridge_weights.py?raw';
import textRequirements from '../bridge/requirements.txt?raw';
import textGuide from '../bridge/README.md?raw';
import checkBridge from '../bridge/check_bridge.py?raw';
import imageGuide from '../diffusion/README.md?raw';
import imageRequirements from '../diffusion/requirements.txt?raw';
import imageCheck from '../diffusion/test_diffusion.py?raw';
import diffusion from '../diffusion/diffusion.py?raw';

import { splitRows } from './dataset-engine.js';
import teacherCLI from '../bridge/teacher.py?raw';
import teacherTests from '../bridge/test_teacher.py?raw';
import teacherGuide from '../bridge/TEACHERS.md?raw';
import mlxRunner from '../bridge/mlx_train.py?raw';
import mlxTests from '../bridge/test_mlx.py?raw';
import mlxGuide from '../bridge/MLX.md?raw';
import mlxRequirements from '../bridge/requirements-mlx.txt?raw';
import ggufCoach from '../bridge/gguf_coach.py?raw';
import ggufTests from '../bridge/test_gguf.py?raw';
import ggufGuide from '../bridge/GGUF.md?raw';
import handoffTool from '../bridge/plan_handoff.py?raw';
import handoffCheck from '../bridge/test_plan_handoff.py?raw';
import handoffHelp from '../bridge/PLAN.md?raw';
const teacherFiles = {
  'teacher.py': teacherCLI,
  'test_teacher.py': teacherTests,
  'TEACHERS.md': teacherGuide,
};
import pairLab from '../bridge/pair_lab.py?raw';
import pairCheck from '../bridge/test_pair_lab.py?raw';
import pairHelp from '../bridge/PAIRS.md?raw';
import latent from '../bridge/latent_lesson.py?raw';
import latentCheck from '../bridge/test_latent_lesson.py?raw';
import latentHelp from '../bridge/LATENT.md?raw';
const textFiles = {
  'pair_lab.py': pairLab,
  'test_pair_lab.py': pairCheck,
  'PAIRS.md': pairHelp,
  'latent_lesson.py': latent,
  'test_latent_lesson.py': latentCheck,
  'LATENT.md': latentHelp,
  ...teacherFiles,
  'plan_handoff.py': handoffTool,
  'test_plan_handoff.py': handoffCheck,
  'PLAN.md': handoffHelp,
  'mlx_train.py': mlxRunner,
  'test_mlx.py': mlxTests,
  'MLX.md': mlxGuide,
  'requirements-mlx.txt': mlxRequirements,
  'gguf_coach.py': ggufCoach,
  'test_gguf.py': ggufTests,
  'GGUF.md': ggufGuide,

  'bridge.py': bridge,
  'check_bridge.py': checkBridge,
  'README.md': textGuide,
  'bridge_common.py': common,
  'bridge_training.py': training,
  'bridge_weights.py': weights,
  'requirements.txt': textRequirements,
};
const imageFiles = {
  'diffusion.py': diffusion,
  'test_diffusion.py': imageCheck,
  'README.md': imageGuide,
  'requirements.txt': imageRequirements,
};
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

export function buildFieldKit(bank, image, selection, chip) {
  const family = recipes.filter((item) => Boolean(item.image) === image);
  const selected = family.find((item) => item.id === selection) || family[0];
  const rows = exportMemoryBank(bank, 'examples').content;
  const files = {
    ...(image ? imageFiles : textFiles),
    'memory.json': JSON.stringify({ ...bank, enabled: false }, null, 2),
    'examples.jsonl': rows,
    'chat.jsonl': exportMemoryBank(bank, 'chat').content,
    'notebook.md': exportMemoryBank(bank, 'markdown').content,
    'START-HERE.md':
      '# ' +
      selected.name +
      '\n\n' +
      selected.description +
      '\n\n' +
      selected.needs +
      '\n\nRead README.md for setup, licensing and hardware first. Replace example paths with your paths.\n\n```sh\n' +
      selected.command +
      '\n```\n',
    'recipes.json': JSON.stringify(family, null, 2),
  };
  if (!image && chip?.reviewed === true && chip.approved === true && !chip.demo) {
    files['chip.txt'] = chip.instructions;
    files['chip.json'] = JSON.stringify(
      {
        title: chip.title,
        instructions: chip.instructions,
        examples: chip.examples,
        baseModel: chip.baseModel,
      },
      null,
      2,
    );
    files['START-HERE.md'] +=
      '\nTo use your reviewed instructions, add `--system-file chip.txt` to `bridge.py infer`. The examples are in chip.json.\n';
  }
  if (!image)
    files['preferences.jsonl'] = rows
      .split('\n')
      .filter((line) => line && JSON.parse(line).rejected)
      .map((line) => line + '\n')
      .join('');
  return zipFiles(files);
}

function zipFiles(files) {
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, data]) => [name, strToU8(data)])), {
    level: 6,
  });
}

export function teacherZip(plan) {
  if (plan.local) throw Error('Local pet models use the desktop connection.');
  return zipFiles({
    ...teacherFiles,
    'teacher-input.txt': plan.input,
    'teacher-settings.json': JSON.stringify(plan.settings, null, 2),
    'START-HERE.md':
      '# Teacher request\n\nRead TEACHERS.md for setup. Review the destination and prompt again in the terminal. Import teacher-output.json in the same Dataset Garden preview.\n',
  });
}

export function gardenZip(lab, instructions) {
  const { train, heldout, log } = splitRows(lab);
  if (!train.length) throw Error('Approve a training example first.');
  const lines = (rows) => rows.map((row) => JSON.stringify(row) + '\n').join('');
  return zipFiles({
    ...textFiles,
    'START-HERE.md':
      '# Dataset Garden\n\n' +
      instructions +
      '\n\nOnly approved rows are in reviewed.jsonl and its alias examples.jsonl. Keep heldout.jsonl separate. The review log may include private feedback. Check rights and remove sensitive data before sharing.\n',
    'review-log.json': JSON.stringify({ version: 1, rows: log }, null, 2),
    'reviewed.jsonl': lines(train),
    'examples.jsonl': lines(train),
    'heldout.jsonl': lines(heldout),
    'preferences.jsonl': lines(train.filter((row) => row.rejected)),
    'memory.json': JSON.stringify(
      {
        name: 'Reviewed garden',
        enabled: false,
        entries: train.map((row) => ({
          ...row,
          title: row.prompt,
          source: 'Dataset Garden',
          text: row.prompt + '\n' + row.response,
        })),
      },
      null,
      2,
    ),
    ...(lab.original?.trim() ? { 'original.txt': lab.original.trim() } : {}),
    'candidate.txt': lab.candidate.trim(),
    ...(lab.alternative?.trim() ? { 'alternative.txt': lab.alternative.trim() } : {}),
  });
}

export function pairZip(split, settings, result) {
  const lines = (rows) => rows.map((row) => JSON.stringify(row) + '\n').join('');
  const asRows = (pairs) =>
    pairs.flatMap((p) => [p.a, p.b].map((item) => ({ prompt: item.prompt, response: item.label })));
  return zipFiles({
    ...textFiles,
    'train-pairs.jsonl': lines(split.train),
    'heldout-pairs.jsonl': lines(split.heldout),
    'reviewed.jsonl': lines(asRows(split.train)),
    'heldout.jsonl': lines(asRows(split.heldout)),
    'experiment.json': JSON.stringify(
      {
        version: 1,
        settings,
        training: split.train.length,
        test: split.heldout.length,
        ...(result ? { before: result.before, after: result.after, trainingAccuracy: result.history } : {}),
      },
      null,
      2,
    ),
    ...(result
      ? {
          'browser-model.json': JSON.stringify(result.model),
          'predict.mjs': `import { readFileSync } from 'node:fs';
const model = JSON.parse(readFileSync(new URL('./browser-model.json',import.meta.url)));
const values = process.argv.slice(2).map(Number);
if (values.length !== 4 || values.some(n=>!Number.isInteger(n)||n<0||n>99)) throw Error('Supply four integers from 0 to 99.');
const dot=(weights,x)=>x.reduce((s,n,i)=>s+n*weights[i],weights[x.length]);
const x=values.map(n=>n/99*2-1);
const h=model.hidden.map(w=>Math.tanh(dot(w,x)));
console.log(dot(model.output,h)>=0?'yes':'no');
`,
        }
      : {}),
    'START-HERE.md':
      [
        '# Distill Pets · Flip Lab',
        'These generated pairs change one number at a time. Check sample labels and permissions before training. The 80/20 partition keeps both sides together. Keep heldout files out of training.',
        result
          ? 'The browser model takes the four numbers from either supported template in their original order. Run `node predict.mjs 9 2 6 4` for an example. Check experiment.json for before and after metrics on these tasks.'
          : 'Use Train in browser before downloading to also include the JavaScript weights and scores.',
        'For a separate CPU classifier, read PAIRS.md. No third-party Python packages are needed. Run `python3 pair_lab.py train train-pairs.jsonl --test heldout-pairs.jsonl --out model.json`.',
        'For local GPT-2 training, read LATENT.md. Run the dependency-free check `python3 latent_lesson.py --data .` first. In examples using ./lesson-data, substitute . when you are in this folder.',
        'For compatible MLX or Transformers checkpoints, see MLX.md or README.md and set --examples reviewed.jsonl. These are generated examples, not evidence of general model improvement.',
      ].join('\n\n') + '\n',
  });
}
