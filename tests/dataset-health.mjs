import assert from 'node:assert/strict';
import { datasetHealth, healthRecord, looksCutOff, privateDetail } from '../src/dataset-health.js';
import { cleanDock, DEFAULT_DOCK, findStudioViews, STUDIO_VIEWS, VIEW_GROUPS, VIEW_HINTS, dockOrder } from '../src/view-directory.js';
import { cleanAdventure } from '../src/adventure-state.js';

const row = (prompt, response, decision = 'pending', extra = {}) => ({ prompt, response, decision, ...extra });
const ids = (rows) => datasetHealth(rows).findings.map((item) => item.id);

assert.equal(datasetHealth([]).score, null);
const good = [
  row('What carries pollen between apple blossoms?', 'Bees and other visiting insects.', 'train'),
  row('When should I water seedlings?', 'In the morning, when the soil feels dry.', 'train'),
  row('Name one frost-hardy herb.', 'Thyme survives most winters outdoors.', 'hold'),
];
const clean = datasetHealth(good);
assert.deepEqual(clean.findings.filter((item) => item.level !== 'tip'), []);
assert.ok(clean.score >= 90, 'A clean small batch scores well');
assert.deepEqual(clean.counts, { total: 3, train: 2, hold: 1, pending: 0 });

const key = 'sk-' + 'a1B2'.repeat(8);
assert.equal(privateDetail('use ' + key), 'an API key');
assert.equal(privateDetail('Write to kim@orchard.co.uk'), 'an email address');
assert.equal(privateDetail('Write to kim@example.com'), '', 'Reserved example domains are fine');
assert.equal(privateDetail('card 4111 1111 1111 1111'), 'a payment card number');
assert.equal(privateDetail('order 4111 1111 1111 1112'), '', 'Only numbers with a valid card checksum count');
assert.equal(privateDetail('1 + 2 = 3, population 1000000'), '');
assert.ok(ids([row('Key?', key)]).includes('private'));
assert.ok(!JSON.stringify(healthRecord(datasetHealth([row('Key?', key)]))).includes(key), 'The exported record never repeats a secret');

const prose = 'The roots take up water from the soil and the stem carries it upward to every leaf, where sunlight turns it into sugar that feeds the plant and then travels back down toward the';
assert.equal(looksCutOff(prose), true);
assert.equal(looksCutOff(prose + ' roots.'), false);
assert.equal(looksCutOff('Short answer'), false);
assert.equal(looksCutOff('```js\nlet a = 1;'), true);
assert.equal(looksCutOff('```js\nlet a = 1;\n```'), false);
assert.equal(looksCutOff('Steps to follow when planting:\n'.repeat(6) + '- Dig a hole\n- Add compost and water it every day for a week'), false, 'A list may end without a full stop');

assert.ok(ids([row('Return the city as JSON.', '{"city": "Oslo"')]).includes('json'));
assert.ok(!ids([row('Return the city as JSON.', '{"city": "Oslo"}')]).includes('json'));
assert.ok(ids([row('Greet the customer', 'Hello [insert name], welcome.')]).includes('placeholder'));
assert.ok(ids([row('Who are you?', 'As an AI language model, I do not know.')]).includes('persona'));
assert.ok(ids([row('What is the capital city of Norway today?', 'Oslo', 'train'), row('What is the capital city of Norway today', 'Oslo', 'hold')]).includes('leak'));
assert.ok(ids([row('What is the capital city of Norway today?', 'Oslo'), row('What is the capital city of Norway today', 'Bergen')]).includes('conflict'));
assert.ok(ids(good.slice(0, 2)).includes('no-test'));
const habit = Array.from({ length: 8 }, (_, i) => row('Question ' + ['ants', 'bees', 'cats', 'dogs', 'eels', 'foxes', 'goats', 'hens'][i], 'Great question! Here is fact ' + i + '.'));
assert.ok(ids(habit).includes('opening'));
assert.deepEqual(ids([row('Key?', key, 'skip')]), [], 'Skipped rows are ignored');
const flagged = datasetHealth([...good, row('Key?', key)]);
assert.equal(flagged.label, 'Fix a few things first');
assert.ok(flagged.flagged.has(3) && !flagged.flagged.has(0));
assert.ok(flagged.score < clean.score);

// Navigation keeps every screen reachable and saved docks stay valid.
const every = STUDIO_VIEWS.map(([id]) => id).sort();
assert.deepEqual(VIEW_GROUPS.flatMap(([, list]) => list).sort(), every, 'Each screen belongs to exactly one group');
assert.deepEqual(Object.keys(VIEW_HINTS).sort(), every);
assert.deepEqual(cleanDock(undefined), [...DEFAULT_DOCK]);
assert.deepEqual(cleanDock(['pets', 'pets', 'nope', 7, 'chat']), ['pets', 'chat']);
assert.equal(cleanDock(every).length, 4);
assert.deepEqual(dockOrder(['pets']).slice().sort(), every, 'Unstarred screens stay in the dock');
assert.equal(dockOrder(['pets'])[0], 'pets');
assert.ok(findStudioViews('postcard').includes('adventure'));
assert.equal(cleanAdventure({}).quality, 'auto');
assert.equal(cleanAdventure({ quality: 'light' }).quality, 'light');
assert.equal(cleanAdventure({ quality: 'x' }).quality, 'auto');
console.log('PASS dataset health: secrets, cut-off and broken answers, split leaks, habits, scoring and text-free records; grouped views, saved docks and scenery detail.');
