import assert from 'node:assert/strict';
import { cleanWilds, createWilds } from '../src/wilds.js';

globalThis.document = { addEventListener() {}, getElementById() {}, querySelector() {} };
globalThis.addEventListener = () => {};
globalThis.cancelAnimationFrame = () => {};

const legacy = {
  selected: 'teaching-outing', biome: 'archive', care: { milo: 4 },
  records: [{
    id: 'teaching-outing', kind: 'teach', biome: 'archive', agent: 'milo', student: 'nova',
    status: 'complete', started: 1, taskId: 'original-task',
    text: '===STOP: Open book===\nA stored teaching passage.',
  }],
};
const db = { mode: 'demo', agents: { milo: { name: 'Milo' }, nova: { name: 'Nova' } }, wilds: cleanWilds(legacy) };
const original = structuredClone(db.wilds.records[0]);
let modal = '';
let writes = 0;
let busy = false;
const wilds = createWilds({
  getDB: () => db, getBusy: () => busy, escape: String,
  button: (action, label, cls, attrs) => `<button data-action="${action}" class="${cls}" ${attrs}>${label}</button>`,
  icon: () => '', mascot: () => '', save: () => writes++, render() {},
  openModal: html => { modal = html; },
});
const act = (action, data) => wilds.action(`wilds-${action}`, data);
assert.deepEqual(db.wilds.discoveries, [], 'A legacy save starts with an empty guide');
assert.deepEqual(cleanWilds({ discoveries: ['archive:0', 'archive:0', 'nope', 'archive:3', {}, 'meadow:2'] }).discoveries, ['archive:0', 'meadow:2']);

await act('stop', { id: 'teaching-outing', biome: 'archive', stop: '0' });
assert.match(modal, /New discovery/);
assert.match(modal, /A stored teaching passage/);
assert.match(modal, /Review a model chip/);
assert.equal(writes, 1);
await act('stop', { id: 'teaching-outing', biome: 'archive', stop: '0' });
assert.match(modal, /Already in your field guide/);
assert.equal(writes, 1);
await act('stop', { biome: 'archive', stop: '1.5' });
assert.equal(writes, 1);

await act('biome', { biome: 'coast' });
assert.match(wilds.view(), /data-wilds-scene[^>]*data-biome="coast"/);
assert.equal(db.wilds.selected, 'teaching-outing');
await act('stop', { biome: 'coast', stop: '0' });
assert.match(modal, /Seashell/i);
assert.doesNotMatch(modal, /stored teaching passage/);
await act('stop', { biome: 'coast', stop: '1' });
await act('stop', { biome: 'coast', stop: '2' });
assert.match(modal, /Crystal coast complete/);
assert.match(wilds.view(), /4 of 12 discoveries/);

busy = true;
await act('biome', { biome: 'workshop' });
assert.equal(db.wilds.biome, 'coast');
busy = false;
await act('select', { id: 'teaching-outing' });
assert.match(wilds.view(), /data-wilds-scene[^>]*data-biome="archive"/);
const reloaded = cleanWilds(JSON.parse(JSON.stringify(db.wilds)));
assert.deepEqual(reloaded.discoveries, ['archive:0', 'coast:0', 'coast:1', 'coast:2']);
assert.deepEqual(reloaded.records[0], original);
assert.equal(reloaded.care.milo, 4);

for (const biome of ['meadow', 'archive', 'workshop']) {
  await act('biome', { biome });
  for (const stop of ['0', '1', '2']) await act('stop', { biome, stop });
}
assert.equal(db.wilds.discoveries.length, 12);
assert.match(modal, /12 of 12 discoveries · Field guide complete/);

console.log('PASS: Wilds discovery validation, progress, repeated visits, biome preview, teaching review and old save round trip.');
