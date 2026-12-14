import assert from 'node:assert/strict';
import { createMemoryBank } from '../src/memory-engine.js';
import { withMemory, parseDrafts, contextForDataset, labExamples } from '../src/memory-workflow.js';
const note = { title: 'Sunfish', text: 'Sunfish visit the submerged lighthouse.', source: 'map.txt' };
const bank = createMemoryBank('Ocean', { entries: [note] });
const msgs = [
  { role: 'system', content: 'Help.' },
  { role: 'user', content: 'Where do sunfish go?' },
];
assert.equal(withMemory([bank], msgs), msgs);
bank.enabled = true;
const enriched = withMemory([bank], msgs);
assert.equal(enriched[0].content, 'Help.');
assert.match(enriched[1].content, /submerged lighthouse/);
assert.ok(enriched[1].content.endsWith(msgs[1].content));
assert.equal(msgs[1].content, 'Where do sunfish go?');
assert.equal(withMemory([bank], [msgs[0]]).length, 1);
assert.match(contextForDataset(bank, 'sunfish'), /submerged lighthouse/);
const sample = JSON.stringify([{ prompt: 'Fish?', response: 'Sunfish.', rejected: 'Goldfish.' }]);
assert.equal(parseDrafts('```json\n' + sample + '\n```', 'model')[0].rejected, 'Goldfish.');
for (const data of [
  'no',
  '{}',
  '[]',
  '[null]',
  '[{"prompt":0,"response":"X"}]',
  '[{"prompt":"a","response":"a","rejected":"a"}]',
]) {
  assert.throws(() => parseDrafts(data, 'model'));
}
const row = { prompt: 'Name a fish', vote: 'With the lesson', learned: 'Tuna', baseline: 'Bird' };
const rows = labExamples([
  row,
  { ...row, demo: true },
  { ...row, truncated: true },
  { ...row, vote: 'About the same' },
]);
assert.equal(rows.length, 1);
assert.equal(rows[0].rejected, 'Bird');
console.log('PASS memory consent, scoped context, generated row validation, preferences');
