import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { strFromU8, unzipSync } from 'fflate';
import { chromium } from 'playwright';

const url = pathToFileURL(path.resolve(process.argv[2] || 'build/Distill-Pets-Studio.html')).href;
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox'],
});

const fixture = {
  goal: 'Teach an assistant to verify that stock counts retain valid zeroes.',
  teacher: 'Manual lesson teacher',
  student: 'Manual practice student',
  target: 'Manual evaluation target',
  brief: 'Teach the inventory fallback using ?? and check an ordinary value, zero, and an absent value.',
  attempt: 'A fallback should preserve zero. Try the same check against amount || 12.',
  critique: 'The statement about zero is correct. Logical OR still substitutes the default for zero.',
  instructions:
    'Apply nullish fallback for absent inventory values. Check zero, a positive count, and absence.',
  examples: [
    {
      prompt: 'Repair the fallback for empty nursery tray counts.',
      response: 'Use trayCount ?? 12. Check 0 → 0, 2 → 2, and undefined → 12.',
      rejected: 'Use trayCount || 12.',
    },
  ],
  tests: [
    {
      prompt: 'Repair the pump reading fallback so zero stays zero and missing values default to 9.',
      response:
        'Private scoring reference: require expected outputs for zero, a positive reading, and missing data.',
    },
  ],
};

try {
  const context = await browser.newContext({
    offline: true,
    viewport: { width: 390, height: 844 },
    acceptDownloads: true,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const faults = [];
  const network = [];
  page.on('pageerror', (error) => faults.push(error.message));
  page.on('request', (request) => {
    if (/^https?:/.test(request.url())) network.push(request.url());
  });
  const openTransferLab = async () => {
    await page
      .getByRole('button', { name: 'All views', exact: true })
      .filter({ visible: true })
      .first()
      .click();
    await page.getByRole('dialog').locator('[data-page="transfer"]').click();
  };
  const button = (action) => page.locator(`[data-action="tl-${action}"]`);
  const prompt = () => page.locator('#tl-prompt').textContent();
  const reply = async (answer) => {
    await page.locator('#tl-answer').fill(answer);
    await button('accept').click();
  };
  const checkLayout = async () => {
    const width = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      content: document.documentElement.scrollWidth,
    }));
    assert.ok(
      width.content <= width.viewport + 1,
      `Transfer Lab overflows ${width.viewport}px: ${width.content}px`,
    );
  };

  await page.goto(url);
  await openTransferLab();
  await checkLayout();
  for (const field of ['goal', 'teacher', 'student', 'target']) {
    await page.locator(`#tl-${field}`).fill(fixture[field]);
  }

  await button('start').click();
  assert.ok((await prompt()).includes(fixture.goal));
  await reply(fixture.brief);
  assert.ok((await prompt()).includes(fixture.brief));
  await reply(fixture.attempt);
  assert.ok((await prompt()).includes(fixture.attempt));
  const { critique, instructions, examples, tests } = fixture;
  await reply(JSON.stringify({ critique, instructions, examples, tests }));

  await page.locator('#tl-rights').check();
  await button('approve').click();
  const [download] = await Promise.all([page.waitForEvent('download'), button('pack').click()]);
  assert.match(download.suggestedFilename(), /\.zip$/);
  const exported = await readFile(await download.path());
  const files = unzipSync(exported);
  assert.deepEqual(JSON.parse(strFromU8(files['heldout.jsonl'])), tests[0]);
  assert.deepEqual(JSON.parse(strFromU8(files['reviewed.jsonl'])), examples[0]);
  assert.ok(!strFromU8(files['system.txt']).includes(tests[0].response));

  await button('test').first().click();
  await button('baseline').click();
  assert.equal((await prompt()).trim(), tests[0].prompt);
  await reply('Use a nullish fallback for the pump.');
  await button('target').click();
  const guided = await prompt();
  assert.ok(guided.includes(tests[0].prompt));
  assert.ok(guided.includes(instructions) && guided.includes(examples[0].response));
  assert.ok(!guided.includes(tests[0].response));
  await reply('Use reading ?? 9. Check that 0 stays 0, 6 stays 6, and undefined becomes 9.');
  await page.getByRole('heading', { name: 'Answer A', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'Answer B', exact: true }).waitFor();
  await button('vote-a').click();
  await page.getByRole('heading', { name: /^Answer A · (original|with lesson)$/ }).waitFor();
  await button('ship').first().click();
  for (const action of ['bank', 'chip', 'garden']) await button(action).waitFor({ state: 'visible' });
  await checkLayout();

  await button('garden').click();
  const garden = await page.evaluate(() => JSON.parse(localStorage.getItem('pip-studio-v1')).garden);
  assert.equal(garden.rows.find((row) => row.prompt === examples[0].prompt)?.decision, 'train');
  assert.equal(garden.rows.find((row) => row.prompt === tests[0].prompt)?.decision, 'hold');
  await openTransferLab();
  await page.locator('#tl-import').setInputFiles({
    name: download.suggestedFilename(),
    mimeType: 'application/zip',
    buffer: exported,
  });
  await button('confirm-import').click();
  await button('approve').waitFor({ state: 'visible' });
  assert.equal(await page.locator('#tl-rights').isChecked(), false);
  assert.equal(await page.locator('[data-action="tl-pack"]:visible:enabled').count(), 0);
  assert.deepEqual(faults, [], 'Transfer Lab raised browser errors.');
  assert.deepEqual(network, [], 'Manual Transfer Lab requested a network resource.');
  await page.reload();
  await openTransferLab();
  await button('reset').click();
  await button('confirm-reset').click();
  const requests = [];
  const token = 'fixture-no-api-credit';
  await page.route('https://api.openai.com/**', async (route) => {
    const request = route.request();
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': 'authorization,content-type',
    };
    if (request.method() === 'OPTIONS') return route.fulfill({ headers, status: 204 });
    requests.push({
      url: request.url(),
      auth: request.headers().authorization,
      body: request.postDataJSON(),
    });
    const json = request.url().endsWith('/models')
      ? { data: [{ id: 'test-model' }] }
      : {
          status: 'completed',
          output: [
            { role: 'assistant', type: 'message', content: [{ type: 'output_text', text: fixture.brief }] },
          ],
        };
    await route.fulfill({ json, headers });
  });
  await page.locator('#tl-teacherVia').selectOption('openai');
  await page.locator('#tl-key-openai').fill(token);
  await button('models').click();
  await page.locator('#tl-options-teacher option[value="test-model"]').waitFor({ state: 'attached' });
  for (const field of ['student', 'target', 'goal']) await page.locator('#tl-' + field).fill(fixture[field]);
  await page.locator('#tl-teacher').fill('test-model');
  await button('start').click();
  const preview = await prompt();
  assert.equal(requests.length, 1);
  await button('send').click();
  await page.locator('#tl-answer').waitFor();
  assert.ok((await prompt()).includes(fixture.brief));
  assert.equal(requests.length, 2);
  assert.equal(requests[1].auth, 'Bearer ' + token);
  assert.equal(requests[1].body.input, preview);
  assert.equal(requests[1].body.store, false);
  assert.equal(await page.evaluate((t) => JSON.stringify(localStorage).includes(t), token), false);
  assert.deepEqual(faults, []);
  console.log('PASS mocked OpenAI model discovery, confirmed request and session-only key.');
  await context.close();
  console.log(
    'Transfer Lab passed the offline manual course, reviewed download, blind comparison, Garden handoff, and import review at 390px.',
  );
} finally {
  await browser.close();
}
