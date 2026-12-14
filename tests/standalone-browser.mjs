import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { unzipSync, strFromU8 } from 'fflate';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';

const url = pathToFileURL(path.resolve(process.argv[2] || 'build/Distill-Pets-Studio.html')).href;
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const saved = page => page.evaluate(() => JSON.parse(localStorage.getItem('pip-studio-v1')));
const gotoView = async (page, name) => {
  const menu = page.getByRole('button', { name: 'All views', exact: true }).filter({ visible: true }).first();
  await menu.click();
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
};
const workspace = {
  version: 1,
  mode: 'demo',
  agents: { milo: { model: 'fixture/teacher' }, nova: { model: 'fixture/student' } },
  tasks: [],
  lessons: [],
};

try {
  const offline = await browser.newContext({ offline: true, viewport: { width: 420, height: 912 }, acceptDownloads: true });
  const page = await offline.newPage();
  const network = [];
  const faults = [];
  page.on('request', request => { if (/^https?:/.test(request.url())) network.push(request.url()); });
  page.on('pageerror', error => faults.push(error.message));
  await page.goto(url);
  await page.getByRole('button', { name: 'Try the playground', exact: true }).first().click();
  await page.getByLabel('Your task', { exact: true }).fill('Explain how a rainbow forms.');
  await page.getByRole('button', { name: 'Send task', exact: false }).click();
  await page.getByText('A rainbow is sunlight wearing all its colors!', { exact: false }).first().waitFor();
  assert.ok((await saved(page)).tasks.some(task => task.model === 'playground/sample' && task.demo === true));

  await gotoView(page, 'Dataset Garden');
  await page.locator('[data-action="garden-starter"]').click();
  assert.equal((await saved(page)).garden.rows.length, 3);
  await page.locator('[data-action="garden-train"]').first().click();
  await page.locator('[data-action="garden-hold"]').last().click();
  await page.locator('[data-action="garden-pack"]').first().click();
  const [kit] = await Promise.all([page.waitForEvent('download'), page.locator('[data-action="garden-download"]').click()]);
  const gardenFiles = unzipSync(await readFile(await kit.path()));
  assert.ok(gardenFiles['teacher.py'] && gardenFiles['mlx_train.py'] && gardenFiles['gguf_coach.py']);
  assert.equal(strFromU8(gardenFiles['heldout.jsonl']).trim().split('\n').length,1);
  await gotoView(page, 'Teaching workshop');
  await page.locator('[data-action="learn-audit"]').click();
  await page.getByText('Latest dataset check', { exact: true }).waitFor();
  assert.match(await page.locator('.learn-core').innerText(), /Rust \/ WebAssembly/);

  await gotoView(page, 'Forge studio');
  await page.locator('#forge-diagram-mount > svg').waitFor();
  await page.locator('[data-action="forge-template"][data-template="sequence"]').click();
  await page.locator('#forge-diagram-mount').getByText('Send a task', { exact: true }).waitFor();

  await gotoView(page, 'Code studio');
  await page.getByLabel('Build something', { exact: true }).fill('Build a colorful counter app.');
  await page.getByRole('button', { name: 'Build project', exact: true }).click();
  const preview = page.frameLocator('#code-preview');
  await preview.getByRole('button', { name: 'Add a little joy' }).click();
  await preview.getByText('1', { exact: true }).waitFor();

  await gotoView(page, 'Customize');
  await page.locator('#custom-species-milo').selectOption('red-panda');
  await page.locator('#custom-skin-milo').selectOption('pixel');
  const wardrobe = page.locator('.wardrobe-card').filter({ has: page.locator('#custom-species-milo') });
  const silhouettes = new Set();
  for (const outfit of ['trail-hat', 'moon-pin', 'rain-cape']) {
    const tile = wardrobe.locator(`[data-outfit="${outfit}"]`);
    await tile.click();
    assert.equal(await tile.getAttribute('aria-pressed'), 'true');
    const canvas = wardrobe.locator('.wardrobe-stage canvas');
    assert.equal(await canvas.getAttribute('data-outfit-preview'), outfit);
    silhouettes.add(await canvas.evaluate(element => element.toDataURL()));
  }
  assert.equal(silhouettes.size, 3);

  await gotoView(page, 'Memory banks');
  await page.locator('[data-action="bank-starter"]').click();
  await page.locator('[data-action="bank-kits-tab"]').click();
  for (const [kind, main] of [['text','bridge.py'], ['image','diffusion.py']]) {
    const [kit] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('[data-action="bank-'+kind+'-kit"]').click(),
    ]);
    const entries = unzipSync(await readFile(await kit.path()));
    assert.match(strFromU8(entries['examples.jsonl']), /pollination/);
    assert.match(strFromU8(entries['README.md']), /Distill Pets/);
    assert.equal(strFromU8(entries[main]), await readFile((kind==='text'?'bridge/':'diffusion/')+main,'utf8'));
  }
  await gotoView(page, 'Open World');
  await page.getByRole('button', {name:/Meet characters/}).click();
  await page.getByRole('button', {name:'Talk to Pip the Reviewer',exact:true}).click();
  await page.locator('[data-npc-command="topic"]').click();
  await page.getByRole('button', {name:'Give me a field exercise'}).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('#modal').waitFor({state:'hidden'});
  await page.locator('[data-action="world-exit"]').click();

  await gotoView(page, 'Settings');
  const [backup] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Export workspace', exact: true }).click(),
  ]);
  assert.equal(backup.suggestedFilename(), 'pip-workspace.json');
  const exported = JSON.parse(await readFile(await backup.path(), 'utf8'));
  assert.equal(exported.version, 1);
  assert.equal(exported.agents.milo.pet, 'red-panda');
  assert.equal(exported.agents.milo.outfit, 'rain-cape');
  await page.reload();
  assert.equal((await saved(page)).tasks.length, 1);
  assert.deepEqual(network, [], 'Opening and using the offline edition must make zero network requests.');
  assert.deepEqual(faults, []);
  await offline.close();

  const workerless = await browser.newContext({ offline: true });
  await workerless.addInitScript(() => { globalThis.Worker = undefined; });
  const fallback = await workerless.newPage();
  await fallback.goto(url);
  await gotoView(fallback, 'Teaching workshop');
  await fallback.locator('[data-action="learn-audit"]').click();
  await fallback.getByText('Latest dataset check', { exact: true }).waitFor();
  assert.match(await fallback.locator('.learn-core').innerText(), /JavaScript fallback/);
  await workerless.close();

  const online = await browser.newContext({ viewport: { width: 1200, height: 850 } });
  await online.addInitScript(workspace => localStorage.setItem('pip-studio-v1', JSON.stringify({ ...workspace, mode: 'live' })), workspace);
  const live = await online.newPage();
  const requests = [];
  let refreshes = 0;
  await live.route('https://openrouter.ai/api/v1/models', async route => {
    refreshes++;
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { data: [{ id: 'fixture/teacher', name: 'Standalone fixture teacher', context_length: 4096 }] },
    });
  });
  await live.route('https://openrouter.ai/api/v1/chat/completions', async route => {
    const request = route.request();
    requests.push({ method: request.method(), key: request.headers().authorization, body: request.postDataJSON() });
    await route.fulfill({
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: { model: 'fixture/teacher', choices: [{ message: { content: 'Direct provider fixture response.' } }] },
    });
  });
  await live.goto(url);
  await gotoView(live, 'Settings');
  await live.getByText(/bundled catalog from/).waitFor();
  assert.equal(refreshes, 0, 'Opening Settings does not refresh the catalog.');
  await live.getByRole('button', { name: 'Refresh models', exact: true }).click();
  await live.getByText(/1 text-output models available · live catalog/).waitFor();
  assert.equal(refreshes, 1);
  await live.getByLabel('OpenRouter API key').fill('standalone-fixture-key');
  await live.getByRole('button', { name: 'Use live OpenRouter' }).click();
  await gotoView(live, 'Workspace');
  await live.getByLabel('Your task', { exact: true }).fill('Request a direct provider response.');
  await live.getByRole('button', { name: 'Send task', exact: false }).click();
  await live.getByText('Direct provider fixture response.', { exact: true }).waitFor();
  assert.ok(requests.length >= 1);
  assert.ok(requests.every(request => request.method === 'POST' && request.key === 'Bearer standalone-fixture-key' && request.body.model === 'fixture/teacher'));
  assert.doesNotMatch(JSON.stringify(await saved(live)), /standalone-fixture-key/);
  console.log('PASS file:// standalone offline with embedded Rust WASM, workerless fallback, Playground, Mermaid, code preview, pets, backup and reload. Explicit OpenRouter transport and catalog refresh verified with browser fixtures.');
} finally {
  await browser.close();
}
