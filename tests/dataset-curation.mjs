import assert from 'node:assert/strict';
import { auditRows, proposeSplit } from '../src/dataset-curation.js';
import { splitRows } from '../src/dataset-engine.js';

const row = (prompt, extra = {}) => ({
  prompt,
  response: 'A grounded response.',
  decision: 'pending',
  ...extra,
});
const base = 'How can orchard gardeners protect young apple tree roots from severe frost';
const related = row(base + ' overnight', { response: 'Use mulch.' });
const rows = [
  row(base, { decision: 'train' }),
  related,
  row('Compare grafting methods in early spring', { group: 'shared' }),
  row('When should a soil test be done?', { group: 'shared' }),
  row('Which tools need occasional cleaning?', { group: 'shared', decision: 'skip' }),
  row(''),
  row('Explain dormant pruning.'),
  row('EXPLAIN DORMANT PRUNING？'),
];
const original = structuredClone(rows);
const audited = auditRows(rows);
assert.deepEqual(audited.groups, [[0, 1], [2, 3], [5], [6, 7]]);
assert.deepEqual(
  audited.pairs.map(({ left, right, kind, conflict }) => ({ left, right, kind, conflict })),
  [
    { left: 0, right: 1, kind: 'near-duplicate', conflict: true },
    { left: 6, right: 7, kind: 'duplicate', conflict: false },
  ],
);
const split = proposeSplit(rows, { holdoutFraction: 0.4 });
assert.deepEqual(split.train, [0, 1, 6]);
assert.deepEqual(split.hold, [2, 3]);
assert.equal(split.targetHold, 2);
assert.deepEqual(split.blocked, [5, 7]);
assert.deepEqual(rows, original);
assert.deepEqual(proposeSplit(rows, { holdoutFraction: 0.4 }), split);
const planned = structuredClone(rows);
for (const { index, decision } of split.decisions) planned[index].decision = decision;
assert.deepEqual(auditRows(planned).overlaps, []);
assert.equal(splitRows({ rows: planned }).train.length, 3);
assert.equal(splitRows({ rows: planned }).heldout.length, 2);

const overlap = [
  row(base, { decision: 'train', group: 'a' }),
  { ...related, decision: 'hold' },
  row('Independent wording', { group: 'a' }),
];
assert.deepEqual(auditRows(overlap).overlaps, [{ train: [0], hold: [1] }]);
assert.deepEqual(proposeSplit(overlap).blocked, [2]);
assert.deepEqual(proposeSplit(overlap).decisions, []);

const nearChain = [
  row(base),
  row(base + ' overnight'),
  row(base + ' overnight outdoors'),
  row(base + ' overnight outdoors safely with mulch'),
];
assert.deepEqual(auditRows(nearChain).groups, [[0, 1, 2, 3]]);
assert.equal(
  auditRows(nearChain).pairs.some(({ left, right }) => left === 0 && right === 3),
  false,
);
assert.deepEqual(proposeSplit(nearChain).train, [0, 1, 2, 3]);
assert.deepEqual(proposeSplit(nearChain).hold, []);

const malformed = [
  null,
  row('x', { rejected: {} }),
  row('z'.repeat(1501)),
  row('quality', { review: { score: 2 } }),
];
assert.deepEqual(proposeSplit(malformed).blocked, [0, 1, 2]);
assert.ok(auditRows(malformed).flags.some(({ code, index }) => code === 'low-review' && index === 3));
assert.deepEqual(proposeSplit(new Array(1)).blocked, [0]);
assert.throws(() => auditRows(new Array(61)), /60/);
assert.throws(() => proposeSplit([], { holdoutFraction: NaN }), /fraction/);
const large = Array.from({ length: 60 }, (_, index) =>
  row('Task ' + index, { group: 'group ' + Math.floor(index / 2) }),
);
assert.equal(proposeSplit(large).hold.length, 12);
assert.equal(proposeSplit(large, { holdoutFraction: 1 }).hold.length, 60);
assert.equal(proposeSplit(large, { holdoutFraction: 0 }).train.length, 60);
console.log('Dataset curation checks passed.');
