import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright';

const executablePath = process.env.DISTILL_ELECTRON;
if (!executablePath) throw new Error('Set DISTILL_ELECTRON to an Electron executable before running this smoke test.');

const fixture = createServer((request, response) => {
  const headers = { 'Content-Type': 'application/json' };
  if (request.url === '/v1/models') {
    response.writeHead(200, headers).end(JSON.stringify({ data: [{ id: 'fixture-pet' }] }));
  } else if (request.url === '/v1/chat/completions') {
    request.resume();
    response.writeHead(200, headers).end(JSON.stringify({ choices: [{ message: { content: 'Hello from local inference.' } }] }));
  } else {
    response.writeHead(404, headers).end('{}');
  }
});
const main = fileURLToPath(new URL('./main.mjs', import.meta.url));
const profile = await mkdtemp(path.join(tmpdir(), 'distill-electron-smoke-'));
await new Promise(resolve => fixture.listen(0, '127.0.0.1', resolve));
const positionals = process.env.DISTILL_ELECTRON_PACKAGED === '1' ? [] : [main];
const graphics = process.platform === 'linux' ? ['--ozone-platform=headless', '--disable-gpu'] : [];
const launch = () => electron.launch({
  executablePath,
  args: [...positionals, `--user-data-dir=${profile}`, ...graphics],
  env: { ...process.env, DISTILL_PETS_OLLAMA_PORT: String(fixture.address().port), DISTILL_PETS_UNSLOTH_PORT: String(fixture.address().port) },
  timeout: 30000,
});

let app;
try {
  app = await launch();
  const page = await app.firstWindow();
  const draft = 'A durable desk note for the studio';
  await page.locator('body').waitFor();
  await page.waitForFunction(() => globalThis.distillDesktop);
  const origin = new URL(page.url()).origin;
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  const direct = await fetch(`${origin}/api/desktop/models`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  assert.equal(direct.status, 403, 'plain local HTTP must not reach the private model gateway');
  const result = await page.evaluate(async () => {
    const request = (route, input) => fetch(route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    const models = await request('/api/desktop/models', {});
    const chat = await request('/api/desktop/complete', { model: 'ollama:fixture-pet', messages: [{ role: 'user', content: 'Hello' }] });
    return { models: await models.json(), chat: await chat.json(), hasRawIpc: Boolean(window.ipcRenderer) };
  });
  assert.ok(result.models.models.some(model => model.id === 'ollama:fixture-pet'));
  assert.ok(result.models.models.some(model => model.id === 'unsloth:fixture-pet'));
  assert.equal(result.chat.text, 'Hello from local inference.');
  assert.equal(result.hasRawIpc, false);
  await page.getByRole('textbox', { name: 'Your task' }).fill(draft);
  const savedFile = path.join(profile, 'Distill Pets Workspace', 'workspace.json');
  const deadline = Date.now() + 10000;
  let storedDraft;
  while (Date.now() < deadline && storedDraft !== draft) {
    try { storedDraft = JSON.parse(JSON.parse(await readFile(savedFile, 'utf8')).current.workspace).drafts.task; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (storedDraft !== draft) await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(storedDraft, draft, 'editing a draft through the studio must save to disk');
  await app.close();
  app = await launch();
  const reopened = await app.firstWindow();
  await reopened.waitForFunction(() => globalThis.distillDesktop);
  assert.equal(await reopened.getByRole('textbox', { name: 'Your task' }).inputValue(), draft, 'workspace must survive a new backend port');
  assert.notEqual(new URL(reopened.url()).origin, origin);
  console.log('PASS Electron integration: isolated bridge, private local-model discovery and completion, durable workspace across restarts.');
} finally {
  await app?.close();
  fixture.closeAllConnections();
  await new Promise(resolve => fixture.close(resolve));
  await rm(profile, { recursive: true, force: true });
}
