import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';

test('saves queued before an incoming workspace keep their original revision chain', async () => {
  const preload = await readFile(new URL('./preload.cjs', import.meta.url), 'utf8');
  const calls = [];
  let resolveFirst;
  let receive;
  let bridge;
  const firstResponse = new Promise(resolve => { resolveFirst = resolve; });
  const electron = {
    contextBridge:{ exposeInMainWorld(_name, exposed) { bridge = exposed; } },
    ipcRenderer:{
      sendSync:() => ({revision:'initial',workspace:'initial workspace'}),
      invoke(_action, workspace, revision) {
        calls.push({ workspace, revision });
        return calls.length === 1 ? firstResponse : Promise.resolve({saved:true,state:'synced',revision:`saved-${workspace}`});
      },
      on(_name, callback) { receive = callback; },
    },
  };
  runInNewContext(preload, {require:() => electron});
  bridge.onWorkspaceUpdate((_workspace, accept) => accept());
  const first = bridge.saveWorkspace('first-local');
  const queued = bridge.saveWorkspace('queued-local');
  await new Promise(resolve => setImmediate(resolve));
  receive(null, { workspace:'incoming', revision:'incoming-revision' });
  const newGeneration = bridge.saveWorkspace('after-accept');
  resolveFirst({saved:true,state:'synced',revision:'first-local-revision'});
  await Promise.all([first, queued, newGeneration]);
  assert.deepEqual(calls, [
    { workspace:'first-local', revision:'initial' },
    { workspace:'queued-local', revision:'first-local-revision' },
    { workspace:'after-accept', revision:'incoming-revision' },
  ]);
});
