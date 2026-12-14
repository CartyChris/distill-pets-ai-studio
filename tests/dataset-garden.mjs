import assert from 'node:assert/strict';
import {
  cleanGarden,
  appendRows,
  splitRows,
  parseBatch,
  applyJudgment,
  teacherPlan,
  seedBrief,
  issueFor,
  readTeacherReply,
} from '../src/dataset-engine.js';
const input = [
  { prompt: 'What makes a tide?', response: 'Gravitational forces.', decision: 'train' },
  { prompt: 'Explain the moon.', response: 'A satellite.' },
];
const lab = cleanGarden({ goal: 'Explain the sea', seed: 'Ocean notes.', rows: input, key: 'secret' });
assert.equal(lab.rows.length, 2);
assert.ok(!JSON.stringify(lab).includes('secret'));
assert.equal(lab.rows[1].decision, 'pending');
assert.equal(splitRows(lab).train.length, 1);
lab.rows[1].decision = 'hold';
assert.equal(splitRows(lab).heldout.length, 1);
const before = lab.rows.length;
assert.throws(() => appendRows(lab, [{ prompt: '  WHAT makes a tide? ', response: 'Other.' }]), /duplicate/i);
assert.equal(lab.rows.length, before);
lab.rows[1].prompt = 'What makes a tide?';
assert.throws(() => splitRows(lab), /overlap|duplicate/i);
lab.rows[1].prompt = 'Explain the moon.';
assert.ok(issueFor({ prompt: 'x', response: 'x' }));
assert.throws(() => parseBatch('bad', 'teacher'));
assert.throws(() => parseBatch(JSON.stringify(input), 'teacher', true));
const rows = parseBatch(JSON.stringify(input), 'teacher', false);
assert.equal(rows[0].decision, 'pending');
assert.ok(!seedBrief(lab).includes('A satellite.'));
assert.throws(() => applyJudgment(rows, '[{"id":1,"score":5,"note":"OK"}]'));
assert.ok(!rows[0].review);
applyJudgment(rows, JSON.stringify(rows.map((_, i) => ({ id: i + 1, score: 3, note: 'Check again.' }))));
assert.equal(rows[0].review.score, 3);
assert.equal(rows[0].decision, 'pending');
for (const provider of ['openai', 'anthropic', 'gemini', 'openrouter', 'nim', 'claude-code', 'custom']) {
  const plan = teacherPlan(
    { provider, model: 'small', executable: '/bin/test', key: 'secret' },
    'Ocean notes.',
  );
  assert.ok(!JSON.stringify(plan).includes('secret'));
  assert.match(JSON.stringify(plan), /Ocean notes/);
}
assert.throws(() =>
  teacherPlan({ provider: 'openai', model: 'x', endpoint: 'https://key@x.com/secret' }, 'x'),
);
assert.throws(() => teacherPlan({ provider: 'openai', model: 'x', endpoint: 'http://unsafe.org' }, 'x'));
assert.equal(
  readTeacherReply('anthropic', { content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn' }),
  'ok',
);
assert.throws(() =>
  readTeacherReply('openai', { choices: [{ finish_reason: 'length', message: { content: 'cut' } }] }),
);
console.log('PASS stage isolation, row checks, reviewer contract, secret-free teacher previews');
const gem = teacherPlan({ provider: 'gemini', model: 'models/example' }, 'hello');
assert.equal(
  gem.destination,
  'https://generativelanguage.googleapis.com/v1beta/models/example:generateContent',
);
assert.equal(
  readTeacherReply('gemini', {
    candidates: [
      {
        content: { parts: [{ thought: true, text: 'not output' }, { text: 'answer' }] },
        finishReason: 'STOP',
      },
    ],
  }),
  'answer',
);
const ext = teacherPlan(
  { provider: 'anthropic', model: 'own-model', endpoint: 'https://gateway.example/messages' },
  'hello',
);
assert.equal(ext.browser, false);
assert.equal(ext.env, 'TEACHER_API_KEY');
assert.throws(
  () =>
    splitRows({
      rows: [
        { prompt: 'STRAẞE?', response: 'a', decision: 'train' },
        { prompt: 'strasse?', response: 'b', decision: 'hold' },
      ],
    }),
  /overlap/,
);
const local = teacherPlan({ provider: 'local', model: 'ollama:fixture' }, 'test');
assert.equal(local.preview.body.model, 'ollama:fixture');
assert.equal(local.preview.body.maxTokens, 4096);
assert.equal(local.preview.forwardedTo.body.model, 'fixture');
assert.ok(gem.preview.headers['x-goog-api-key']);
