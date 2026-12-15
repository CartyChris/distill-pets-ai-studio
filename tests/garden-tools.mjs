import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { cleanGarden, splitRows, seedBrief } from '../src/dataset-engine.js';
import { templateRows, datasetZip, proposedReview, fromWorkspace, buildRows } from '../src/garden-tools.js';
assert.equal(
  templateRows('Which zone for {city}?', 'Zone {code}.', 'city,code\n"Atlanta, GA",A')[0].prompt,
  'Which zone for Atlanta, GA?',
);
assert.throws(() => templateRows('{unknown}', '{code}', 'city,code\nParis,1'), /column/);
assert.throws(() => templateRows('{city}', '{code}', 'city,code\nParis,1\nRome,'), /column/);
const s = cleanGarden({
  goal: 'teach',
  seed: 'A mistake',
  track: 'repair',
  rows: [
    { prompt: 'One', response: 'Correct', rejected: 'Incorrect', group: 'x', decision: 'train' },
    { prompt: 'Two', response: 'Secret', decision: 'hold' },
    { prompt: 'Three', response: 'Unread', decision: 'pending', group: 'x' },
    { prompt: 'Four', response: 'Ignored', decision: 'skip' },
  ],
});
assert.equal(s.track, 'repair');
assert.match(seedBrief(s), /repair/i);
assert.doesNotMatch(seedBrief(s), /Secret|Ignored/);
assert.equal(proposedReview(s).decisions[0].decision, 'train');
const files = unzipSync(datasetZip(s));
assert.equal(JSON.parse(strFromU8(files['chat.jsonl'])).messages[1].content, 'Correct');
assert.equal(JSON.parse(strFromU8(files['dpo.jsonl'])).chosen, 'Correct');
assert.equal(JSON.parse(strFromU8(files['heldout.jsonl'])).response, 'Secret');
assert.doesNotMatch(strFromU8(files['reviewed.jsonl']), /Secret|Ignored|Unread/);
assert.equal(
  fromWorkspace({ tasks: [{ demo: true, status: 'complete', text: 'test', prompt: 'q' }], lessons: [] })
    .length,
  0,
);
assert.equal(buildRows('Q: A\nA: B')[0].response, 'B');
s.rows[2].decision = 'hold';
assert.throws(() => splitRows(s), /family/);
assert.throws(() => datasetZip(s), /family/);
assert.throws(() => datasetZip(cleanGarden()), /training/i);
console.log('PASS family separation, clean training exports, practice exclusion, draft isolation');
