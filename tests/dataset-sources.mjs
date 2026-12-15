import assert from 'node:assert/strict';
import { appendRows } from '../src/dataset-engine.js';
import { parseDataset } from '../src/dataset-sources.js';

const pair = { prompt: 'What?', response: 'This.' };
const rejected = { ...pair, rejected: 'That.' };
assert.deepEqual(parseDataset(JSON.stringify(pair)), [pair]);
assert.deepEqual(parseDataset(JSON.stringify([pair])), [pair]);
assert.deepEqual(
  parseDataset(
    '{"question":"What?","answer":"This."}\n{"prompt":"What?","chosen":"This.","rejected":"That."}',
  ),
  [pair, rejected],
);
assert.deepEqual(
  parseDataset('Q: What?\nA: This.\n\nQuestion: Why?\nAnswer: For this reason.\nMore detail.'),
  [pair, { prompt: 'Why?', response: 'For this reason.\nMore detail.' }],
);
assert.deepEqual(parseDataset('\uFEFFquestion,answer,source\r\n"What?","This.\r\nWith a ""quote"".",Notes'), [
  { ...pair, response: 'This.\r\nWith a "quote".', source: 'Notes' },
]);
assert.deepEqual(parseDataset('question\tanswer\n"What?"\t"This."'), [pair]);
assert.deepEqual(parseDataset('question\tanswer\n"What?"\t"This.\nSecond line."'), [
  { ...pair, response: 'This.\nSecond line.' },
]);
assert.deepEqual(
  parseDataset(JSON.stringify({ instruction: 'What?', input: 'Given data.', output: 'This.' })),
  [{ ...pair, prompt: 'What?\n\nGiven data.' }],
);
const system = { role: 'system', content: 'Use facts.' };
const user = { role: 'user', content: 'What?' };
const assistant = { role: 'assistant', content: 'This.' };
const other = { role: 'assistant', content: 'That.' };
const context = [system, user, assistant, { role: 'user', content: 'Again?' }];
assert.deepEqual(parseDataset(JSON.stringify({ messages: [...context, assistant] })), [
  { prompt: 'system: Use facts.\n\nuser: What?\n\nassistant: This.\n\nuser: Again?', response: 'This.' },
]);
assert.deepEqual(
  parseDataset(
    JSON.stringify({
      conversations: [
        { from: 'human', value: 'What?' },
        { from: 'gpt', value: 'This.' },
      ],
    }),
  ),
  [pair],
);
assert.deepEqual(parseDataset(JSON.stringify({ prompt: [user], chosen: [assistant], rejected: [other] })), [
  rejected,
]);
assert.deepEqual(parseDataset(JSON.stringify({ chosen: [user, assistant], rejected: [user, other] })), [
  rejected,
]);
assert.throws(
  () =>
    parseDataset(
      JSON.stringify({ chosen: [user, assistant], rejected: [{ ...user, content: 'Why?' }, other] }),
    ),
  /same conversation/,
);
assert.throws(
  () =>
    parseDataset(JSON.stringify({ messages: [user, { role: 'assistant', content: [], tool_calls: [] }] })),
  /text|tool/i,
);
assert.throws(() => parseDataset('question,answer\n"What?,This.'), /quote.*line 2/i);
assert.throws(() => parseDataset('question,answer\nWhat?,This.,extra'), /line 2/i);
assert.throws(() => parseDataset('{"prompt":"What?","response":"This."}\n{bad}', 'jsonl'), /line 2/i);
assert.throws(() => parseDataset('Q: What?'), /answer/i);
assert.throws(() => parseDataset(JSON.stringify({ ...pair, prompt: 'x'.repeat(1501) })), /1,500/);
assert.throws(() => parseDataset(JSON.stringify({ ...pair, source: 'x'.repeat(241) })), /240/);
assert.throws(() => parseDataset(JSON.stringify(Array(61).fill(pair))), /60/);
assert.throws(() => parseDataset('x'.repeat(2_000_001)), /2 MB/);
assert.throws(() => parseDataset(JSON.stringify({ ...pair, rejected: pair.response })), /distinct/i);
const garden = { rows: [] };
appendRows(garden, parseDataset(JSON.stringify({ ...pair, decision: 'train' })));
assert.deepEqual(garden.rows, [{ ...pair, decision: 'pending' }]);
assert.deepEqual(parseDataset('prompt,response,chosen,rejected\nWhat?,This.,,\nWhy?,,Because.,Maybe.'), [
  pair,
  { prompt: 'Why?', response: 'Because.', rejected: 'Maybe.' },
]);
assert.throws(
  () => parseDataset('question,answer\nWhat?,"This.\nSecond line."\nWhy?,Because.,extra'),
  /line 4/i,
);
assert.throws(
  () => parseDataset(JSON.stringify({ messages: [{ ...user, content: 'x'.repeat(1501) }, assistant] })),
  /1,500/,
);
assert.throws(
  () => appendRows(garden, parseDataset(JSON.stringify([{ prompt: 'New?', response: 'Yes.' }, pair]))),
  /duplicate/i,
);
assert.equal(garden.rows.length, 1);
console.log('Dataset source checks passed.');
