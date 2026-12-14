import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { unzipSync, strFromU8 } from 'fflate';
const browser = await chromium.launch();
const calls = [],
  errors = [];
let researchGate;
const url = process.env.APP_URL || 'http://127.0.0.1:5173';
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    acceptDownloads: true,
  });
  page.setDefaultTimeout(16000);
  page.on('pageerror', (err) => errors.push(err.message));
  await page.route('**/api/models', (r) =>
    r.fulfill({ json: { models: [{ id: 'fixture/teacher', name: 'Teacher' }] } }),
  );
  await page.route('**/api/complete', (r) => {
    calls.push(r.request().postDataJSON());
    return r.fulfill({ json: { text: 'Found it.', model: 'fixture/teacher' } });
  });
  await page.route('https://openrouter.ai/**', async (r) => {
    const body = r.request().postDataJSON();
    calls.push(body);
    const delta = body.plugins
      ? {
          content: 'Verified guide to tides',
          annotations: [
            { type: 'url_citation', url_citation: { title: 'Tides', url: 'https://example.org/tides' } },
          ],
        }
      : { content: JSON.stringify([{ prompt: 'What causes tides?', response: 'Gravity.' }]) };
    if (body.plugins && researchGate) await researchGate;
    return r.fulfill({
      contentType: 'text/event-stream',
      body:
        'data: ' + JSON.stringify({ choices: [{ delta, finish_reason: 'stop' }] }) + '\n\ndata: [DONE]\n\n',
    });
  });
  const act = (name) =>
    page
      .locator('[data-action="bank-' + name + '"]')
      .first()
      .click();
  const preview = async (title, count) => {
    const dialog = page.getByRole('dialog', { name: title });
    await dialog.waitFor();
    assert.equal(calls.length, count);
    assert.match(await dialog.textContent(), /https:\/\/openrouter\.ai\/api\/v1\/chat\/completions/);
    assert.doesNotMatch(await dialog.textContent(), /fixture-secret-not-a-real-key/);
    return {
      dialog,
      body: JSON.parse(await dialog.locator('#bank-request-body').textContent()),
      send: () => dialog.getByRole('button', { name: 'Send request' }).click(),
    };
  };
  const view = async (name) => {
    await page.locator('[data-action="views"]:visible').first().click();
    await page.locator('dialog [data-page="' + name + '"]').click();
  };
  const data = () => page.evaluate(() => JSON.parse(localStorage.getItem('pip-studio-v1')));
  const fits = async () =>
    assert.ok(
      await page.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          [...document.querySelectorAll('.grove button')].every(
            (b) => b.getBoundingClientRect().right <= innerWidth + 1,
          ),
      ),
    );
  await page.goto(url);
  await view('settings');
  await page.fill('#api-key', 'fixture-secret-not-a-real-key');
  await page.selectOption('#model-milo', 'fixture/teacher');
  await view('memory');
  await fits();
  await page.fill('#bank-name', 'Coastal secrets');
  await act('create');
  await page.setInputFiles('#bank-file', {
    name: 'field.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('Sunfish visit a submerged lighthouse. <img src=x onerror="alert(1)">'),
  });
  await page.locator('.grove-list summary').first().click();
  await page
    .getByText(/submerged lighthouse/)
    .first()
    .waitFor();
  assert.equal(await page.locator('.grove img').count(), 0);
  assert.equal((await data()).banks[0].enabled, false);
  await act('share');
  await page.locator('dialog [data-action="bank-enable"]').click();
  assert.equal((await data()).banks[0].enabled, true);
  await view('workspace');
  await page.fill('#task-input', 'Where are sunfish?');
  await page.locator('[data-action="send"]').click();
  await page.getByText('Found it.', { exact: false }).first().waitFor();
  assert.match(JSON.stringify(calls[0].messages), /submerged lighthouse/);
  await view('memory');
  await act('generate-tab');
  await page.fill('#bank-goal', 'Teach tides');
  await page.selectOption('#bank-source', 'web');
  await page.locator('[data-action="bank-generate"]:enabled').waitFor();
  const beforeDrafts = calls.length;
  await act('generate');
  let researchPreview = await preview('Review web research request', beforeDrafts);
  assert.deepEqual(researchPreview.body.plugins, [{ id: 'web', max_results: 5 }]);
  assert.equal(researchPreview.body.messages[1].content, 'Teach tides');
  await researchPreview.dialog.getByRole('button', { name: 'Cancel' }).click();
  await researchPreview.dialog.waitFor({ state: 'hidden' });
  assert.equal(calls.length, beforeDrafts);
  await act('generate');
  researchPreview = await preview('Review web research request', beforeDrafts);
  await researchPreview.send();
  let draftPreview = await preview('Review dataset writer request', beforeDrafts + 1);
  assert.deepEqual(calls.at(-1), researchPreview.body);
  assert.match(draftPreview.body.messages[1].content, /Verified guide/);
  await page.keyboard.press('Escape');
  await draftPreview.dialog.waitFor({ state: 'hidden' });
  assert.equal(calls.length, beforeDrafts + 1);

  await act('generate');
  researchPreview = await preview('Review web research request', beforeDrafts + 1);
  await researchPreview.send();
  draftPreview = await preview('Review dataset writer request', beforeDrafts + 2);
  await draftPreview.send();
  await page.locator('[data-action="bank-keep"]').first().waitFor();
  assert.deepEqual(calls.at(-1), draftPreview.body);
  assert.equal((await data()).banks[0].entries.length, 1);
  const research = calls.find((c) => c.plugins);
  assert.ok(research);
  assert.doesNotMatch(JSON.stringify(research), /submerged lighthouse/);
  assert.match(JSON.stringify(calls.at(-1)), /Verified guide/);
  await page.locator('.grove-draft textarea').first().fill('The gravity of the Moon and Sun.');
  await act('keep');
  await fits();
  assert.equal((await data()).banks[0].entries.length, 2);
  await page.selectOption('#bank-source', 'bank');
  await page.fill('#bank-goal', 'Teach sunfish');
  await act('generate');
  const bankPreview = await preview('Review dataset writer request', beforeDrafts + 3);
  assert.match(bankPreview.body.messages[1].content, /submerged lighthouse/);
  await bankPreview.send();
  await page.locator('[data-action="bank-discard"]').first().waitFor();
  assert.deepEqual(calls.at(-1), bankPreview.body);
  assert.match(JSON.stringify(calls.at(-1)), /submerged lighthouse/);
  assert.ok(!calls.at(-1).plugins);
  await act('discard');
  assert.equal((await data()).banks[0].entries.length, 2);
  await page.selectOption('#bank-source', 'web');
  let releaseResearch;
  researchGate = new Promise((resolve) => { releaseResearch = resolve; });
  await act('generate');
  researchPreview = await preview('Review web research request', beforeDrafts + 4);
  const [request] = await Promise.all([
    page.waitForRequest('https://openrouter.ai/api/v1/chat/completions'),
    researchPreview.send(),
  ]);
  assert.deepEqual(request.postDataJSON(), researchPreview.body);
  await page.locator('.grove [data-action="stop"]').click();
  releaseResearch();
  researchGate = null;
  await page.locator('.grove [data-action="bank-generate"]').waitFor();
  assert.equal(calls.length, beforeDrafts + 5);
  assert.equal(await page.locator('dialog[open]').count(), 0);
  await act('kits-tab');
  await fits();
  const download = async (name) => {
    const [file] = await Promise.all([page.waitForEvent('download'), act(name)]);
    return unzipSync(await readFile(await file.path()));
  };
  for (const [name, path] of [
    ['text-kit', 'bridge.py'],
    ['image-kit', 'diffusion.py'],
  ]) {
    const files = await download(name);
    assert.ok(files[path]?.length > 1000);
    assert.match(strFromU8(files['examples.jsonl']), /gravity of the Moon/);
    assert.match(strFromU8(files['memory.json']), /example.org\/tides/);
    assert.doesNotMatch(
      Object.values(files)
        .map((f) => strFromU8(f))
        .join(''),
      /fixture-secret-not-a-real-key/,
    );
  }
  await page.reload();
  await view('memory');
  assert.equal((await data()).banks[0].entries.length, 2);
  await act('workshop');
  await page.locator('.learn-hero').waitFor();
  assert.equal((await data()).teaching.rows[0].approved, false);
  await view('memory');
  await page.locator('.grove').getByRole('button', { name: 'Dataset Garden' }).click();
  await page.getByRole('heading', { name: 'Dataset Garden', exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    'PASS phone import, retrieval, request previews, cancel, stop, review, portable kits and handoffs',
  );
} finally {
  await browser.close();
}
