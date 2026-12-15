// Compile the very same Python and dataset packager as the app. Verify both
// extracted zip layouts before they are offered as standalone downloads.
import { build } from 'esbuild';
import { unzipSync, strFromU8 } from 'fflate';
import { readFile, mkdir, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { createMemoryBank } from '../src/memory-engine.js';

const compiled = await build({
  entryPoints: ['src/field-kits.js'],
  bundle: true,
  write: false,
  format: 'esm',
  platform: 'browser',
  loader: { '.py': 'text', '.md': 'text', '.txt': 'text' },
});
const { buildFieldKit, gardenZip } = await import(
  'data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].contents).toString('base64')
);
const example = {
  prompt: 'Where does a lighthouse stand?',
  response: 'A small lighthouse on a rocky headland above the sea.',
  rejected: 'A lighthouse underwater.',
  source: 'Sample for testing only',
};
const bank = createMemoryBank('Lighthouse sample', { entries: [example] });
const chip = {
  approved: true,
  reviewed: true,
  demo: false,
  title: 'Plain language',
  instructions: 'Use short sentences.',
  examples: [],
};
const python = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
await mkdir('build/kits', { recursive: true });
for (const kind of ['Text', 'Image']) {
  const image = kind === 'Image';
  const zip = buildFieldKit(bank, image, image ? 'image' : 'lora');
  const unpacked = unzipSync(zip);
  const dir = await mkdtemp(path.join(tmpdir(), 'distill-kit-'));
  try {
    for (const [name, data] of Object.entries(unpacked)) {
      assert.match(name, /^[a-zA-Z_0-9-]+\.[a-z0-9]+$/i);
      if (/\.(py|md|txt)$/.test(name) && !['START-HERE.md', 'notebook.md'].includes(name))
        assert.equal(
          strFromU8(data),
          await readFile(path.join(image ? 'diffusion' : 'bridge', name), 'utf8'),
          name,
        );
      await writeFile(path.join(dir, name), data);
    }
    assert.ok(unpacked['README.md'] && unpacked['requirements.txt']);
    assert.equal(JSON.parse(strFromU8(unpacked['examples.jsonl'])).prompt, example.prompt);
    const run = (...args) => execFileSync(python, args, { cwd: dir, encoding: 'utf8', timeout: 90000 });
    if (image) {
      const plan = run('diffusion.py', 'generate', '--profile', 'sdxl-lcm', '--prompt', 'fox', '--dry-run');
      assert.match(plan, /lcm/i);
      run('-m', 'unittest', '-q');
    } else {
      assert.equal(JSON.parse(run('bridge.py', 'inspect')).preference_pairs, 1);
      assert.equal(
        JSON.parse(
          run(
            'bridge.py',
            'train',
            '--method',
            'dpo',
            '--examples',
            'preferences.jsonl',
            '--model',
            './base-model',
            '--output',
            'adapter',
            '--dry-run',
          ),
        ).status,
        'dry_run',
      );
      run('check_bridge.py');
      for (const name of ['test_gguf.py', 'test_teacher.py', 'test_mlx.py', 'test_plan_handoff.py','test_pair_lab.py','test_latent_lesson.py']) {
        assert.ok(unpacked[name]);
        run(name);
      }
      // Verify the actual reviewed export against the Python consumer.
      const reviewed = unzipSync(
        gardenZip(
          {
            rows: [
              { ...example, decision: 'train' },
              { prompt: 'A separate test task', response: 'Reserved', decision: 'hold' },
              { prompt: 'Unreviewed task', response: 'Draft', decision: 'pending' },
            ],
            candidate: 'Give a concise answer.',
          },
          'Test export',
        ),
      );
      for (const [name, data] of Object.entries(reviewed)) await writeFile(path.join(dir, name), data);
      const summary = JSON.parse(run('bridge.py', 'inspect'));
      assert.equal(summary.examples, 1);
      assert.equal(summary.memory_entries, 1);
      assert.equal(summary.preference_pairs, 1);
      assert.doesNotMatch(strFromU8(reviewed['memory.json']), /Reserved|Draft/);
      assert.equal(JSON.parse(strFromU8(reviewed['heldout.jsonl'])).response, 'Reserved');
      assert.ok(!unpacked['chip.txt']);
      const custom = unzipSync(buildFieldKit(bank, false, 'local', chip));
      assert.equal(strFromU8(custom['chip.txt']), chip.instructions);
      assert.ok(!unzipSync(buildFieldKit(bank, false, 'local', { ...chip, demo: true }))['chip.txt']);
    }
    const out = 'build/kits/Distill-Pets-' + kind + '-Kit.zip';
    await writeFile(out, zip);
    console.log('PASS extracted and ran', out);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
