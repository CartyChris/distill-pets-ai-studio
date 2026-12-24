import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { makePairs } from '../src/pair-engine.js';

const { outputFiles } = await build({
  entryPoints: [new URL('../src/garden-workshop.js', import.meta.url).pathname],
  bundle: true,
  write: false,
  format: 'esm',
  loader: { '.css': 'empty', '.md': 'text', '.py': 'text' },
});
const source = Buffer.from(outputFiles[0].contents).toString('base64');
const { workshop } = await import('data:text/javascript;base64,' + source);
const database = { garden: {}, agents: { nova: { name: 'Pip' } } };
const app = { escape: String, getDB: () => database, render() {}, save() {} };
globalThis.document = { getElementById: () => null, querySelector: () => null };
const lab = workshop(app, (key, label) => `<button>${label}</button>`);
const split = makePairs({ seed: 11, count: 200, family: 'mixed' });

lab.reset();
assert.match(lab.pairView(), /Practice with Pip/);
assert.match(lab.pairView(), /Pair 1 of 5 · Score 0\/0/);
assert.doesNotMatch(lab.pairView(), /Answer ·/);
await lab.action('next');
assert.match(lab.pairView(), /Pair 1 of 5/);

for (const [index, pair] of split.train.slice(0, 5).entries()) {
  const pickA = index === 0 ? (pair.a.label === 'yes' ? 'no' : 'yes') : pair.a.label;
  await lab.action(pickA);
  assert.match(lab.pairView(), /B is yes/);
  assert.doesNotMatch(lab.pairView(), /Answer ·/);
  await lab.action(pair.b.label);
  assert.match(lab.pairView(), /Answer ·/);
  assert.match(lab.pairView(), new RegExp(`Score ${index}/${index + 1}`));
  if (index === 0) {
    assert.match(lab.pairView(), /Both answers must be correct/);
    await lab.action(pair.a.label);
    assert.match(lab.pairView(), /Score 0\/1/);
  }
  if (index < 4) await lab.action('next');
}

assert.match(lab.pairView(), /Round complete. You solved 4 of 5 pairs./);
await lab.action('fit');
assert.match(lab.pairView(), /Held out · 40 pairs/);
assert.match(lab.pairView(), /Round complete/);
await lab.action('next');
assert.match(lab.pairView(), /Pair 1 of 5 · Score 0\/0/);
assert.doesNotMatch(lab.pairView(), /Answer ·/);

const plainText = lab.pairView().replace(/<[^>]+>/g, '');
assert.ok(plainText.includes(split.train[5].a.prompt));
for (const { a, b } of split.heldout) {
  assert.ok(!plainText.includes(a.prompt));
  assert.ok(!plainText.includes(b.prompt));
}
console.log('Flip Lab practice scoring, replay, and held-out isolation passed.');
