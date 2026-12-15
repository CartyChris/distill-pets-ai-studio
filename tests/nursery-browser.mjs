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
const fixture = [
  ['Which planet is nearest to the Sun?', 'Mercury is nearest to the Sun.'],
  ['What is the square root of 81?', 'The square root of 81 is 9.'],
  ['What gas do plants absorb during photosynthesis?', 'Plants absorb carbon dioxide during photosynthesis.'],
  ['Name the ocean between Africa and Australia.', 'The Indian Ocean lies between Africa and Australia.'],
];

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
  const button = (action) => page.locator(`[data-action="garden-${action}"]`).first();
  const rows = () => page.evaluate(() => JSON.parse(localStorage.getItem('pip-studio-v1')).garden.rows);
  const checkLayout = async () => {
    const { clientWidth, scrollWidth } = await page.evaluate(() => ({
      clientWidth: document.documentElement.clientWidth,
      scrollWidth: document.documentElement.scrollWidth,
    }));
    assert.ok(
      scrollWidth <= clientWidth + 1,
      `Dataset Garden overflows ${clientWidth}px by ${scrollWidth - clientWidth}px`,
    );
  };
  const downloadZip = async (action) => {
    const [download] = await Promise.all([page.waitForEvent('download'), button(action).click()]);
    assert.match(download.suggestedFilename(), /\.zip$/);
    return unzipSync(await readFile(await download.path()));
  };
  const jsonLines = (files, name) => {
    assert.ok(files[name]?.length, `Missing or empty ZIP entry ${name}`);
    return strFromU8(files[name]).trim().split('\n').map(JSON.parse);
  };

  await page.goto(url);
  await page
    .getByRole('button', { name: 'All views', exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await page.getByRole('dialog').locator('[data-page="garden"]').click();
  await button('create').click();
  await page
    .locator('#garden-paste')
    .fill(fixture.map(([prompt, answer]) => `Q: ${prompt}\nA: ${answer}`).join('\n\n'));
  await button('parse').click();
  assert.deepEqual(
    (await rows()).map(({ decision }) => decision),
    Array(4).fill('pending'),
  );
  await checkLayout();

  await button('suggest').click();
  await page.locator('#garden-reviewed').check();
  await button('apply').click();
  const reviewed = await rows();
  assert.equal(reviewed.filter(({ decision }) => decision === 'train').length, 3);
  assert.equal(reviewed.filter(({ decision }) => decision === 'hold').length, 1);
  await button('pack').click();
  const dataset = await downloadZip('data');
  const training = jsonLines(dataset, 'reviewed.jsonl');
  const heldout = jsonLines(dataset, 'heldout.jsonl');
  assert.equal(jsonLines(dataset, 'chat.jsonl').length, 3);
  assert.equal(training.length, 3);
  assert.equal(heldout.length, 1);
  assert.deepEqual(
    training.map(({ prompt }) => prompt).sort(),
    reviewed
      .filter(({ decision }) => decision === 'train')
      .map(({ prompt }) => prompt)
      .sort(),
  );
  assert.equal(heldout[0].prompt, reviewed.find(({ decision }) => decision === 'hold').prompt);
  await checkLayout();

  await button('flip').click();
  await button('fit').click();
  const score = page.locator('#garden-score');
  await score.filter({ hasText: /Both correct/i }).waitFor();
  assert.match(await score.textContent(), /\d+(?:\.\d+)?\s*%/);
  const pairKit = await downloadZip('pairkit');
  assert.ok(jsonLines(pairKit, 'train-pairs.jsonl').length);
  assert.ok(jsonLines(pairKit, 'heldout-pairs.jsonl').length);
  for (const name of ['pair_lab.py', 'latent_lesson.py', 'browser-model.json']) {
    assert.ok(pairKit[name]?.length, `Missing or empty ZIP entry ${name}`);
  }
  assert.ok(JSON.parse(strFromU8(pairKit['browser-model.json'])));
  await checkLayout();
  assert.deepEqual(faults, [], 'Dataset Garden raised browser errors.');
  assert.deepEqual(network, [], 'Offline Nursery requested network resources.');
  await context.close();
  console.log('Nursery passed offline review, dataset and pair exports, and scoring at 390px.');
} finally {
  await browser.close();
}
