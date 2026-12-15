import assert from 'node:assert/strict';
import test from 'node:test';
import { makePairs, predict, trainPairs } from '../src/pair-engine.js';

function inspect(example, family) {
  const pattern =
    family === 'race'
      ? /^Red starts at (\d+) and gains (\d+)\. Blue starts at (\d+) and gains (\d+)\. Is Red ahead\?$/
      : /^Start at (\d+)\. Add (\d+)\. Subtract (\d+)\. Is the result above (\d+)\?$/;
  const match = example.prompt.match(pattern);
  assert.ok(match, example.prompt);
  const numbers = match.slice(1).map(Number);
  assert.ok(numbers.every((number) => number >= 0 && number <= 99));
  const [a, b, c, d] = numbers;
  assert.equal(example.label, a + b > c + d ? 'yes' : 'no');
  return numbers;
}

test('seeded perturbations are valid and keep related examples in one split', () => {
  for (const family of ['race', 'balance', 'mixed']) {
    for (const [seed, count] of [
      [1, 20],
      [27, 1000],
    ]) {
      const settings = { seed, count, family };
      const dataset = makePairs(settings);
      assert.deepEqual(dataset, makePairs(settings));
      assert.notDeepEqual(dataset, makePairs({ ...settings, seed: seed + 1 }));
      assert.equal(dataset.train.length, Math.floor(count * 0.8));
      assert.equal(dataset.heldout.length + dataset.train.length, count);
      const ids = new Set();
      const prompts = new Set();
      const bases = new Map();
      let positiveFirst = 0;
      for (const split of ['train', 'heldout']) {
        for (const pair of dataset[split]) {
          assert.deepEqual(Object.keys(pair).sort(), ['a', 'b', 'family', 'id']);
          assert.equal(typeof pair.id, 'string');
          assert.ok(!ids.has(pair.id));
          ids.add(pair.id);
          assert.ok(family === 'mixed' ? ['race', 'balance'].includes(pair.family) : pair.family === family);
          assert.notEqual(pair.a.label, pair.b.label);
          positiveFirst += Number(pair.a.label === 'yes');
          const a = inspect(pair.a, pair.family);
          const b = inspect(pair.b, pair.family);
          assert.equal(a.filter((value, index) => value !== b[index]).length, 1);
          for (const { prompt } of [pair.a, pair.b]) {
            assert.ok(!prompts.has(prompt), prompt);
            prompts.add(prompt);
          }
          for (const numbers of [a, b]) {
            numbers.forEach((_, index) => {
              const base = JSON.stringify([pair.family, index, numbers.filter((_, i) => i !== index)]);
              assert.ok(!bases.has(base) || bases.get(base) === split);
              bases.set(base, split);
            });
          }
        }
      }
      assert.ok(positiveFirst > 0 && positiveFirst < count);
    }
  }
});

test('invalid options and malformed prompts fail explicitly', () => {
  const options = { seed: 1, count: 100, family: 'mixed' };
  for (const invalid of [{ seed: 0 }, { seed: 1.2 }, { count: 19 }, { count: 1001 }, { family: 'other' }]) {
    assert.throws(() => makePairs({ ...options, ...invalid }), RangeError);
  }
  const { model } = trainPairs(makePairs({ ...options, count: 20 }));
  assert.throws(() => predict(model, '9 or 10?'), TypeError);
});

test('curriculum learns on generated data and serializes for prediction', () => {
  for (const family of ['race', 'balance', 'mixed']) {
    const dataset = makePairs({ seed: 11, count: 180, family });
    const result = trainPairs(dataset);
    assert.ok(result.after.accuracy > result.before.accuracy);
    assert.ok(result.after.strict > result.before.strict);
    assert.ok(result.after.accuracy >= 0.85);
    assert.ok(result.after.flip >= 0.7);
    assert.ok(result.history.length > 1);
    assert.ok(result.history.every((accuracy) => accuracy >= 0 && accuracy <= 1));
    const model = JSON.parse(JSON.stringify(result.model));
    const outcomes = dataset.heldout.map(({ a, b }) => {
      const first = predict(model, a.prompt);
      const second = predict(model, b.prompt);
      return { hits: Number(first === a.label) + Number(second === b.label), flip: first !== second };
    });
    assert.deepEqual(result.after, {
      accuracy: outcomes.reduce((sum, { hits }) => sum + hits, 0) / (2 * outcomes.length),
      strict: outcomes.filter(({ hits }) => hits === 2).length / outcomes.length,
      flip: outcomes.filter(({ flip }) => flip).length / outcomes.length,
    });
    assert.deepEqual(result, trainPairs(dataset));
    assert.deepEqual(result.model, trainPairs({ ...dataset, heldout: dataset.heldout.slice(1) }).model);
  }
});
