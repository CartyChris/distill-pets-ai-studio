import assert from 'node:assert/strict';
import {
  blank,
  cleanFlow,
  requestFor,
  accept,
  lessonFrom,
  verifyReply,
  deliver,
  review,
  applyGarden,
} from '../src/transfer-flow.js';
import { sampleCourse } from '../src/course-engine.js';
import { cleanGarden, splitRows } from '../src/dataset-engine.js';
const s = blank();
Object.assign(s, {
  goal: 'Check zero handling',
  teacher: 'teacher-a',
  student: 'student-b',
  target: 'local-c',
  key: 'SECRET',
});
const example = sampleCourse();
assert.throws(() => requestFor(s, 'student'));
const req = requestFor(s, 'teacher');
assert.equal(req.model, 'teacher-a');
assert.throws(() => verifyReply(req, { request: { ...req, model: 'bad' }, text: 'text' }));
assert.equal(verifyReply(req, { schema: 'distill-pets.reply.v1', request: req, text: 'ok' }), 'ok');
accept(s, req, example.brief);
accept(s, requestFor(s, 'student'), example.attempt);
const coach = requestFor(s, 'coach');
assert.equal(coach.model, s.teacher);
assert.throws(() => accept(s, coach, 'invalid'));
assert(!s.instructions);
accept(s, coach, JSON.stringify(example));
assert.throws(() => deliver(s));
assert.throws(() => requestFor(s, 'target'));
review(s);
assert.ok(deliver(s).approved);
const baseline = requestFor(s, 'baseline'),
  target = requestFor(s, 'target');
assert.equal(baseline.prompt, s.challenge);
assert.ok(!target.prompt.includes(s.tests[0].response));
assert.ok(target.prompt.includes(s.instructions));
assert.ok(!target.prompt.includes(s.examples[0].rejected));
assert.ok(!JSON.stringify(cleanFlow(s)).includes('SECRET'));
assert.equal(lessonFrom(s).target, s.target);
const garden = applyGarden(s, cleanGarden());
assert.equal(splitRows(garden).train.length, 1);
assert.equal(splitRows(garden).heldout.length, 1);
assert.throws(() => applyGarden(s, garden));
s.challenge = 'changed';
assert.throws(() => accept(s, target, 'response'));
s.demo = true;
assert.throws(() => deliver(s));
console.log('PASS role order, reply matching, review, blind tests, draft preservation and separate splits');
