import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { decodeWorkspace, openWorkspaceSync, SYNC_SUBFOLDER } from './workspace-sync.mjs';

function workspace(text) {
  return JSON.stringify({ version: 1, agents: { milo: {}, nova: {} }, tasks: [], lessons: [], drafts: { task: text } });
}

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'distill-workspaces-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('independent devices import and sync successive edits without writing into each other’s head', async t => {
  const root = await fixture(t);
  const incoming = [];
  const a = await openWorkspaceSync(path.join(root, 'a'));
  const b = await openWorkspaceSync(path.join(root, 'b'), record => incoming.push(record));
  await a.save(workspace('first'), null);
  assert.equal((await a.connect(root)).state, 'synced');
  assert.equal((await b.connect(root)).state, 'synced');
  assert.equal(b.bootstrap().workspace, workspace('first'));
  assert.equal(incoming.length, 1);
  await b.save(workspace('second'), b.bootstrap().revision);
  await a.tick();
  assert.equal(a.bootstrap().workspace, workspace('second'));
  assert.equal((await readdir(path.join(root, SYNC_SUBFOLDER))).length, 2);
  const restored = await openWorkspaceSync(path.join(root, 'a'));
  assert.deepEqual(restored.bootstrap(), a.bootstrap());
  assert.equal((await restored.tick()).state, 'synced');
});

test('simultaneous edits are preserved and explicit conflict resolution converges', async t => {
  const root = await fixture(t);
  const a = await openWorkspaceSync(path.join(root, 'a'));
  const b = await openWorkspaceSync(path.join(root, 'b'));
  await a.save(workspace('common'), null);
  await a.connect(root);
  await b.connect(root);
  await b.save(workspace('from the other Mac'), b.bootstrap().revision);
  const result = await a.save(workspace('my local version'), a.bootstrap().revision);
  assert.equal(result.state, 'conflict');
  assert.equal(a.bootstrap().workspace, workspace('my local version'));
  assert.equal(b.bootstrap().workspace, workspace('from the other Mac'));
  assert.equal((await a.resolve('incoming')).state, 'synced');
  assert.equal(a.bootstrap().workspace, workspace('from the other Mac'));
  await b.tick();
  assert.equal(b.bootstrap().workspace, a.bootstrap().workspace);
  const backups = path.join(root, 'a', 'Previous Workspaces');
  const saved = await Promise.all((await readdir(backups)).map(name => readFile(path.join(backups, name), 'utf8')));
  assert.ok(saved.includes(workspace('my local version')));
  assert.ok(saved.includes(workspace('from the other Mac')));
});

test('a renderer that has not accepted incoming data cannot silently overwrite that branch', async t => {
  const root = await fixture(t);
  const a = await openWorkspaceSync(path.join(root, 'a'));
  const b = await openWorkspaceSync(path.join(root, 'b'));
  await a.save(workspace('base'), null);
  await a.connect(root);
  await b.connect(root);
  const rendererRevision = a.bootstrap().revision;
  await b.save(workspace('new from b'), b.bootstrap().revision);
  await a.tick();
  assert.equal(a.bootstrap().workspace, workspace('new from b'));
  assert.equal((await a.save(workspace('unacknowledged renderer draft'), rendererRevision)).state, 'conflict');
  assert.equal((await a.resolve('local')).state, 'synced');
  await b.tick();
  assert.equal(b.bootstrap().workspace, workspace('unacknowledged renderer draft'));
});

test('invalid and symlinked sync files fail closed while the local workspace still saves', async t => {
  const root = await fixture(t);
  const a = await openWorkspaceSync(path.join(root, 'a'));
  await a.connect(root);
  assert.throws(() => decodeWorkspace(JSON.stringify({ ...JSON.parse(workspace('secret')), key: 'example-secret' })), /credentials/);
  const outside = path.join(root, 'outside.json');
  const head = path.join(root, SYNC_SUBFOLDER, 'device-02f6f67d-cc57-49dc-b83a-282904e6b5db.json');
  await writeFile(outside, '{"proof":"preserved"}');
  await symlink(outside, head);
  assert.equal((await a.save(workspace('real edits'), null)).state, 'error');
  assert.equal(a.bootstrap().workspace, workspace('real edits'));
  assert.equal(await readFile(outside, 'utf8'), '{"proof":"preserved"}');
  assert.equal((await a.disconnect()).state, 'local');
  const restored = await openWorkspaceSync(path.join(root, 'a'));
  assert.equal(restored.bootstrap().workspace, workspace('real edits'));
});
