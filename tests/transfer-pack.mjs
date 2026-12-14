import assert from 'node:assert/strict';
import { unzipSync, zipSync, strToU8, strFromU8 } from 'fflate';
import { readTransfer, transferZip, validateLesson } from '../src/transfer-pack.js';

const lesson = {
  schema: 'distill-pets.lesson.v1',
  goal: 'Explain a concept',
  target: 'Local pet',
  teacher: 'Teacher',
  student: 'Student',
  domain: 'Science',
  brief: 'Be clear',
  attempt: 'An attempt',
  critique: 'Use an example',
  instructions: 'Explain using a concrete example.\nKeep it short.',
  examples: [{ prompt: 'Train prompt', response: 'Chosen', rejected: 'Rejected' }],
  tests: [{ prompt: 'Holdout prompt', response: 'Reference' }],
  approved: true,
};

assert.deepEqual(validateLesson({ ...lesson, extras: true }), lesson);
assert.deepEqual(readTransfer(strToU8(JSON.stringify(lesson))), { ...lesson, approved: false });
const bytes = transferZip(lesson);
assert.deepEqual(readTransfer(bytes), { ...lesson, approved: false });

const entries = unzipSync(bytes);
assert.deepEqual(JSON.parse(strFromU8(entries['reviewed.jsonl'])), lesson.examples[0]);
assert.deepEqual(JSON.parse(strFromU8(entries['heldout.jsonl'])), lesson.tests[0]);
assert.equal(strFromU8(entries['system.txt']).trim(), lesson.instructions);
assert.match(strFromU8(entries.Modelfile), /^FROM YOUR_LOCAL_MODEL\nSYSTEM """/);
assert.ok(!strFromU8(entries['skill.md']).includes(lesson.tests[0].response));
assert.ok(!strFromU8(entries['reviewed.jsonl']).includes('Holdout prompt'));
assert.throws(() => transferZip({ ...lesson, approved: false }), /approv/i);
assert.throws(() => transferZip({ ...lesson, demo: true }), /demo/i);
assert.throws(
  () => validateLesson({ ...lesson, tests: [{ prompt: ' Train   Prompt ', response: 'R' }] }),
  /duplicate/i,
);
assert.throws(
  () => validateLesson({ ...lesson, examples: [{ prompt: 'P', response: 'R', rejected: 'R' }] }),
  /rejected/i,
);
assert.throws(() => validateLesson({ ...lesson, instructions: '🐾'.repeat(4001) }), /16,000/);
assert.throws(() => validateLesson({ ...lesson, instructions: 'text\x1B[31m' }), /control/i);
assert.throws(() => readTransfer(new Uint8Array(4 * 1024 * 1024 + 1)), /size/i);
assert.throws(() => readTransfer(bytes.subarray(0, bytes.length - 1)));
assert.throws(
  () => readTransfer(zipSync({ ...entries, '../lesson.json': entries['lesson.json'] }, { level: 0 })),
  /entry/i,
);
const duplicate = bytes.slice();
const zip = new DataView(duplicate.buffer);
const centralOffset = zip.getUint32(duplicate.length - 6, true);
for (let offset = centralOffset; offset < bytes.length - 22; ) {
  const length = zip.getUint16(offset + 28, true);
  const start = offset + 46;
  const entry = strFromU8(duplicate.subarray(start, start + length));
  if (entry === 'heldout.jsonl') {
    const replacement = strToU8('START-HERE.md');
    duplicate.set(replacement, start);
    duplicate.set(replacement, zip.getUint32(offset + 42, true) + 30);
  }
  offset = start + length;
}
assert.throws(() => readTransfer(duplicate), /duplicate/i);
assert.throws(() => readTransfer(zipSync(entries)), /stored/i);
assert.doesNotThrow(() => readTransfer(zipSync({ 'lesson.json': entries['lesson.json'] }, { level: 0 })));
const badSize = bytes.slice();
new DataView(badSize.buffer).setUint32(centralOffset + 24, 0xffffffff, true);
assert.throws(() => readTransfer(badSize), /size/i);
const badCrc = duplicate.slice();
const localNameSize = zip.getUint16(26, true);
badCrc[30 + localNameSize] ^= 1;
assert.throws(() => readTransfer(badCrc), /checksum/i);
const modelfile = unzipSync(transferZip({ ...lesson, instructions: 'An example of """' })).Modelfile;
assert.ok(!strFromU8(modelfile).includes('An example'));
console.log('Transfer pack round-trip, review, dataset separation, and input bounds passed.');
