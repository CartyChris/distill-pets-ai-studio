import assert from 'node:assert/strict';
import { buildPrompt, domains, parseCoaching, sampleCourse } from '../src/course-engine.js';

assert.deepEqual(Object.keys(domains), ['code', 'design', 'ml', 'defense', 'custom']);
const lesson = sampleCourse();
assert.equal(lesson.approved, false);
assert.equal(lesson.demo, true);
assert.ok(lesson.baseline && lesson.targetAnswer);

const { critique, instructions, examples, tests } = lesson;
const coaching = { critique, instructions, examples, tests };
const wrapped = '```json\n' + JSON.stringify(coaching) + '\n```';
assert.deepEqual(parseCoaching(wrapped), coaching);
assert.throws(() => parseCoaching('Missing JSON'), /JSON/);
assert.throws(() => parseCoaching(JSON.stringify({ ...coaching, instructions: ' ' })), /instructions/);
assert.throws(() => parseCoaching(JSON.stringify({ ...coaching, examples: [] })), /examples/);
assert.throws(
  () =>
    parseCoaching(
      JSON.stringify({
        ...coaching,
        tests: [{ ...tests[0], prompt: '  ' + examples[0].prompt.toUpperCase() + '  ' }],
      }),
    ),
  /distinct/,
);
assert.throws(
  () =>
    parseCoaching(
      JSON.stringify({
        ...coaching,
        tests: [{ ...tests[0], prompt: 'Another task' }],
        instructions: instructions + '\n' + tests[0].response,
      }),
    ),
  /reference answer/,
);

const state = {
  ...lesson,
  source: 'fixture_source',
  brief: 'fixture_demonstration',
  attempt: 'fixture_attempt',
  critique: 'fixture_critique',
  tests: [{ prompt: 'fixture_reference_prompt', response: 'fixture_reference_answer' }],
  challenge: 'fixture_challenge',
};
assert.ok(buildPrompt('teacher', state).includes(state.source));
assert.ok(buildPrompt('student', state).includes(state.brief));
assert.ok(buildPrompt('coach', state).includes(state.attempt));
assert.equal(buildPrompt('baseline', state), state.challenge);
const target = buildPrompt('target', state);
assert.ok(target.includes(state.instructions) && target.includes(JSON.stringify(state.examples[0].response)));
assert.ok(!target.includes(state.examples[0].rejected));
for (const role of ['teacher', 'student', 'coach', 'baseline', 'target']) {
  assert.ok(!buildPrompt(role, state).includes(state.tests[0].response));
}
for (const role of ['teacher', 'student', 'coach', 'baseline']) {
  assert.ok(!buildPrompt(role, state).includes(state.instructions));
}
for (const content of [state.brief, state.attempt, state.critique, state.tests[0].prompt]) {
  assert.ok(!target.includes(content));
}
assert.throws(() => buildPrompt('other', state), /role/);
assert.throws(() => buildPrompt('target', { ...state, challenge: examples[0].prompt }), /practice/);
assert.equal(buildPrompt('baseline', { ...state, challenge: examples[0].prompt }), examples[0].prompt);
assert.match(buildPrompt('teacher', { ...state, domain: 'defense' }), /defensive/);
console.log('Course engine checks passed.');
