import assert from 'node:assert/strict';
import { test } from 'node:test';
import { playPanel } from '../src/play-panel.js';
import { cleanPlaybook } from '../src/playbook.js';
import { createPawPatterns } from '../src/world-play.js';

test('Paw Patterns hides guesses, supports retry, and adds one sign per round', () => {
  const rng = [0, 0.25, 0.5, 0.75, 0.25, 0];
  const game = createPawPatterns(() => rng.shift() ?? 0);
  assert.equal(game.act('next').phase, 'idle');
  const pattern = game.act('start').pattern;
  assert.deepEqual(pattern, ['flower', 'leaf', 'star']);
  pattern.reverse();
  assert.equal(game.act('flower').phase, 'show');
  assert.deepEqual(game.status().pattern, ['flower', 'leaf', 'star']);
  assert.deepEqual(game.act('hide').pattern, []);
  assert.equal(game.act('invalid').entered, 0);
  assert.equal(game.act('leaf').phase, 'miss');
  assert.deepEqual(game.act('retry').pattern, ['flower', 'leaf', 'star']);

  const first = game.status().pattern;
  for (let length = 3; length <= 6; length++) {
    const signs = game.status().pattern;
    assert.equal(signs.length, length);
    assert.deepEqual(signs.slice(0, 3), first);
    game.act('hide');
    signs.forEach(sign => game.act(sign));
    assert.equal(game.status().phase, length === 6 ? 'done' : 'clear');
    assert.equal(game.status().best, length);
    if (length < 6) game.act('next');
  }
  assert.equal(game.act('flower').best, 6);
  assert.equal(game.act('start').length, 3);
  assert.equal(game.status().best, 6);
});

test('Play panel includes Paw Patterns alongside ordinary breaks and the passport', () => {
  const html = playPanel({
    book: cleanPlaybook(),
    agents: { milo: { name: 'Milo' }, nova: { name: 'Nova' } },
    places: [],
    activity: null,
    escape: value => value,
    button: (_action, label) => `<button>${label}</button>`,
  });
  assert.match(html, /Paw Patterns memory game/);
  assert.match(html, /Milo leaves a pattern.*Nova repeat it/);
  assert.match(html, /data-paw-cue="start"/);
  assert.match(html, /Pocket picnic/);
  assert.match(html, /nature-walk passport/);
});
