import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, realpath, rename, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

const DEVICE = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const HEAD = /^device-([a-f0-9-]+)\.json$/;
const LIMIT = 16 * 1024 * 1024;
const MAX_DEVICES = 32;
export const SYNC_SUBFOLDER = 'Distill Pets Workspace Sync';

function digest(serialized) {
  return createHash('sha256').update(serialized).digest('hex');
}

export function decodeWorkspace(serialized) {
  if (typeof serialized !== 'string') throw new Error('This file is not a supported Distill Pets workspace.');
  if (Buffer.byteLength(serialized) > LIMIT) throw new Error('This workspace exceeds the 16 MB sync limit.');
  const data = JSON.parse(serialized);
  if (data?.version !== 1 || !data.agents?.milo || !data.agents?.nova || !Array.isArray(data.tasks) || !Array.isArray(data.lessons)) {
    throw new Error('This file is not a supported Distill Pets workspace.');
  }
  if (['key', 'apiKey', 'localApiKey', 'openRouterKey'].some(key => Object.hasOwn(data, key))) {
    throw new Error('Remove credentials before sharing a workspace.');
  }
  return serialized;
}

function readSnapshot(record) {
  if (!record || Array.isArray(record.clock) || !Number.isSafeInteger(record.updatedAt) || record.updatedAt <= 0) {
    throw new Error('The workspace snapshot is invalid.');
  }
  const clock = Object.entries(record.clock ?? {});
  if (!clock.length || clock.length > MAX_DEVICES || clock.some(([id, count]) => !DEVICE.test(id) || !Number.isSafeInteger(count) || count < 1)) {
    throw new Error('The workspace sync history is invalid.');
  }
  const workspace = decodeWorkspace(record.workspace);
  return { workspace, clock: Object.fromEntries(clock), updatedAt: record.updatedAt, digest: digest(workspace) };
}

export function compareClocks(left, right) {
  let greater = false;
  let smaller = false;
  for (const id of new Set([...Object.keys(left), ...Object.keys(right)])) {
    greater ||= (left[id] ?? 0) > (right[id] ?? 0);
    smaller ||= (left[id] ?? 0) < (right[id] ?? 0);
  }
  if (greater && smaller) return 'concurrent';
  if (greater) return 'later';
  if (smaller) return 'earlier';
  return 'equal';
}

function mergeClocks(snapshots) {
  const merged = {};
  for (const snapshot of snapshots) {
    for (const [id, count] of Object.entries(snapshot.clock)) {
      merged[id] = Math.max(merged[id] ?? 0, count);
    }
  }
  return merged;
}

async function readJson(filename) {
  let file;
  try {
    file = await open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | constants.O_NONBLOCK);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > LIMIT * 4 + 65536) throw new Error('A workspace snapshot is unavailable or too large.');
    return JSON.parse(await file.readFile('utf8'));
  } finally {
    await file.close();
  }
}

async function writeJson(filename, value) {
  const temporary = `${filename}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, JSON.stringify(value), { mode: 0o600, flag: 'wx', flush: true });
    await rename(temporary, filename);
  } finally {
    await rm(temporary, { force: true });
  }
}

export async function openWorkspaceSync(directory, onIncoming = () => {}) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const filename = path.join(directory, 'workspace.json');
  const saved = await readJson(filename);
  const device = DEVICE.test(saved?.device) ? saved.device : randomUUID();
  let current = saved?.current ? readSnapshot(saved.current) : null;
  let pending = saved?.pending ? readSnapshot(saved.pending) : null;
  let folder = typeof saved?.folder === 'string' ? saved.folder : null;
  let queue = Promise.resolve();
  let lastPublished = null;
  let candidates = [];
  let status = { state: 'local', message: 'This workspace is saved on this Mac.' };

  function getStatus() {
    return { ...status, folder, hasConflict: status.state === 'conflict' };
  }

  function serialize(operation) {
    const result = queue.then(operation).catch(error => {
      status = { state: 'error', message: error.message || 'Could not save the workspace.' };
      return { ...getStatus(), revision: current?.digest ?? null };
    });
    queue = result;
    return result;
  }

  function persist(values = {}) {
    return writeJson(filename, { device, current, pending, folder, ...values });
  }

  async function syncDirectory() {
    const requested = path.join(folder, SYNC_SUBFOLDER);
    const canonicalFolder = await realpath(folder);
    if (folder !== canonicalFolder) throw new Error('The selected sync folder has moved. Choose it again.');
    try { await mkdir(requested, { mode: 0o700 }); } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    const info = await lstat(requested);
    if (!info.isDirectory() || info.isSymbolicLink()) throw new Error('The workspace sync location must be a folder.');
    return requested;
  }

  async function getSharedHeads(shared) {
    const files = (await readdir(shared)).filter(name => DEVICE.test(name.match(HEAD)?.[1] ?? '') && name !== `device-${device}.json`);
    if (files.length > MAX_DEVICES - 1) throw new Error('This folder contains more than 32 connected copies.');
    const rows = await Promise.all(files.map(async name => {
      const parsed = await readJson(path.join(shared, name));
      return parsed ? readSnapshot(parsed) : null;
    }));
    return rows.filter(Boolean);
  }

  async function backup(snapshot) {
    const backups = path.join(directory, 'Previous Workspaces');
    await mkdir(backups, { recursive: true, mode: 0o700 });
    await writeJson(path.join(backups, `${snapshot.digest}.json`), JSON.parse(snapshot.workspace));
  }

  async function replace(snapshot, nextPending = pending) {
    const previous = current;
    if (previous && previous.digest !== snapshot.digest) await backup(previous);
    await persist({ current: snapshot, pending: nextPending });
    current = snapshot;
    pending = nextPending;
    if (previous?.digest !== current.digest) onIncoming({ workspace: current.workspace, revision: current.digest });
  }

  function fork(workspace, bases) {
    const clock = mergeClocks(bases);
    clock[device] = (clock[device] ?? 0) + 1;
    return readSnapshot({ workspace, clock, updatedAt: Date.now() });
  }

  async function reconcile() {
    const shared = folder ? await syncDirectory() : null;
    const upstream = shared ? await getSharedHeads(shared) : [];
    const heads = [current, ...upstream].filter(Boolean);
    let maximal = heads.filter(head => !heads.some(other => compareClocks(other.clock, head.clock) === 'later'));
    if (pending) maximal = [current, pending, ...maximal].filter(Boolean);
    const unique = new Map(maximal.map(head => [head.digest, head]));
    candidates = Array.from(unique.values()).sort((a, b) => b.updatedAt - a.updatedAt || a.digest.localeCompare(b.digest));
    if (candidates.length > 1) {
      status = { state: 'conflict', message: 'Two copies changed independently. Choose which to continue. Previous copies stay in your local backup folder.' };
      return getStatus();
    }

    if (maximal.length) {
      const preferred = current?.digest === maximal[0].digest ? current : maximal[0];
      const clock = mergeClocks(maximal);
      if (!current || current.digest !== preferred.digest || compareClocks(current.clock, clock) !== 'equal') {
        await replace({ ...preferred, clock });
      }
    }
    if (shared && current) {
      const stamp = JSON.stringify([shared, current.digest, current.clock]);
      const head = path.join(shared, `device-${device}.json`);
      if (stamp !== lastPublished || !(await lstat(head).catch(error => { if (error.code === 'ENOENT') return null; throw error; }))) {
        await writeJson(head, current);
        lastPublished = stamp;
      }
    }
    status = shared
      ? { state: 'synced', message: 'Workspace sync is on. Changes are saved to the selected folder.' }
      : { state: 'local', message: 'This workspace is saved on this Mac.' };
    return getStatus();
  }

  return {
    bootstrap: () => ({ workspace: current?.workspace ?? null, revision: current?.digest ?? null }),
    status: getStatus,
    save: (workspace, expected) => serialize(async () => {
      const content = decodeWorkspace(workspace);
      const revision = digest(content);
      if (current?.digest !== revision) {
        let nextPending = pending;
        if (current && expected !== current.digest && current.digest !== pending?.digest) {
          if (pending) await backup(pending);
          nextPending = current;
        }
        const next = fork(content, current ? [current] : []);
        await persist({ current: next, pending: nextPending });
        current = next;
        pending = nextPending;
      }
      try { await reconcile(); }
      catch (error) { status = { state: 'error', message: error.message || 'Could not sync the workspace.' }; }
      return { ...getStatus(), revision, saved: true };
    }),
    connect: selected => serialize(async () => {
      const selectedFolder = await realpath(selected);
      await persist({ folder: selectedFolder });
      folder = selectedFolder;
      lastPublished = null;
      return reconcile();
    }),
    disconnect: () => serialize(async () => {
      await persist({ folder: null });
      folder = null;
      lastPublished = null;
      return reconcile();
    }),
    tick: () => serialize(reconcile),
    resolve: choice => serialize(async () => {
      await reconcile();
      if (candidates.length < 2 || !['local', 'incoming'].includes(choice)) return getStatus();
      const selected = choice === 'local' ? current : candidates.find(row => row.digest !== current?.digest);
      if (!selected) return getStatus();
      for (const record of [current, pending, ...candidates].filter(Boolean)) await backup(record);
      await replace(fork(selected.workspace, [current, ...candidates].filter(Boolean)), null);
      const next = await reconcile();
      return { ...next, revision: current?.digest ?? null };
    }),
    idle: () => queue,
  };
}
