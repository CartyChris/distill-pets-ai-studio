import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const url = process.env.APP_URL || 'http://127.0.0.1:5198';
const open = async (options) => {
  const page = await (await browser.newContext(options)).newPage();
  const faults = [];
  page.on('pageerror', (error) => faults.push(error.message));
  await page.route('**/api/models', (route) => route.fulfill({ json: { models: [] } }));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  return { page, faults };
};
const heading = (page) => page.locator('.stage-head h1').textContent();
try {
  const { page: phone, faults } = await open({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const dock = phone.locator('.mobile-nav');
  assert.equal(await dock.locator('[data-page]').count(), 20, 'Every screen stays in the dock');
  assert.deepEqual(await dock.locator('[data-page]').evaluateAll((list) => list.slice(0, 4).map((item) => item.dataset.page)), ['workspace', 'garden', 'adventure', 'chat']);

  // A newly opened screen starts at its top. Back returns to the same place.
  await dock.locator('[data-page="garden"]').click();
  await phone.evaluate(() => scrollTo(0, 500));
  await phone.waitForTimeout(300);
  const left = await phone.evaluate(() => scrollY);
  assert.ok(left > 300);
  await dock.locator('[data-page="chat"]').click();
  assert.equal(await phone.evaluate(() => scrollY), 0);
  assert.match(await phone.title(), /^Conversations/);
  await phone.goBack();
  assert.equal(await heading(phone), 'Dataset Garden');
  assert.ok(Math.abs((await phone.evaluate(() => scrollY)) - left) < 5, 'Back restores the reading position');
  await phone.reload();
  assert.equal(await heading(phone), 'Dataset Garden', 'A reload stays on the same screen');

  // Stars choose the first four, within the limit, and survive a reload.
  await phone.getByRole('button', { name: 'More views', exact: true }).click();
  const dialog = phone.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Keep Pets in the phone dock' }).click();
  await phone.getByText('The dock holds 4 screens.', { exact: false }).waitFor();
  await dialog.getByRole('button', { name: 'Keep Conversations in the phone dock' }).click();
  await dialog.getByRole('button', { name: 'Keep Pets in the phone dock' }).click();
  assert.equal(await dialog.getByRole('button', { name: 'Keep Pets in the phone dock' }).getAttribute('aria-pressed'), 'true');
  await phone.reload();
  assert.equal(await dock.locator('[data-page]').nth(3).getAttribute('data-page'), 'pets');

  // The dataset check finds a planted secret, leads to it and never blocks review.
  const secret = 'sk-' + 'a1B2'.repeat(8);
  await dock.locator('[data-page="garden"]').click();
  await phone.locator('[data-action="garden-create"]').click();
  await phone.locator('#garden-paste').fill(`Q: Which insects visit apple blossoms?\nA: Mostly bees.\n\nQ: What is the service key?\nA: ${secret}\n\nQ: When do seedlings need water?\nA: In the morning.`);
  await phone.locator('[data-action="garden-parse"]').click();
  const card = phone.locator('.gh-card');
  await card.getByText('Private detail in one example').waitFor();
  assert.ok(Number(await card.locator('.gh-score b').textContent()) < 90);
  await card.getByRole('button', { name: 'Show row 2' }).click();
  assert.equal(await phone.locator('#garden-rows [id^="garden-row-"]').count(), 1);
  await phone.locator('#garden-rows [data-action="garden-skip"]').click();
  await card.getByText('Looking healthy').waitFor();
  await phone.locator('[data-action="garden-undo"]').click();
  await card.getByText('Private detail in one example').waitFor();
  await phone.locator('[data-action="garden-deck"]').click();
  assert.equal(await phone.locator('#garden-rows [id^="garden-row-"]').count(), 1);
  await phone.locator('#garden-rows [data-action="garden-train"]').click();
  assert.match(await phone.locator('.gh-deck-bar [role="status"]').textContent(), /1 of 2/);
  assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= innerWidth));

  // Clearing a batch can be taken back.
  await phone.locator('[data-action="garden-clear"]').click();
  await phone.locator('[data-action="garden-confirm-clear"]').click();
  await phone.locator('[data-action="garden-undo"]').click();
  assert.match(await phone.locator('.garden-counts').textContent(), /2 to review.*1 training/);
  assert.deepEqual(faults, []);

  const { page: desk, faults: deskFaults } = await open({ viewport: { width: 1350, height: 900 }, deviceScaleFactor: 2 });
  assert.equal(await desk.locator('.sidebar [data-page]').count(), 20);
  await desk.locator('.sidebar [data-page="garden"]').click();
  await desk.locator('[data-action="garden-starter"]').click();
  await desk.evaluate(() => document.activeElement?.blur());
  await desk.keyboard.press('j');
  await desk.keyboard.press('t');
  await desk.keyboard.press('h');
  await desk.keyboard.press('t');
  assert.match(await desk.locator('.garden-counts').textContent(), /0 to review.*2 training.*1 held out/);
  await desk.keyboard.press('u');
  assert.match(await desk.locator('.garden-counts').textContent(), /1 to review/);
  await desk.locator('#garden-rowsearch').fill('bloom in different');
  assert.equal(await desk.locator('#garden-rows [id^="garden-row-"]').count(), 1);
  assert.match(await desk.locator('.garden-counts').textContent(), /1 to review/, 'Typing in search never triggers a shortcut');

  // The world arrives on demand and keeps taps made while it loads.
  await desk.locator('.sidebar [data-page="adventure"]').click();
  await desk.locator('[data-action="world-fit"]').click();
  await desk.waitForFunction(() => document.querySelector('#world-canvas')?.width > 1000 && !document.querySelector('.adventure[data-loading]'));
  await desk.locator('.world-tabs [data-tab="world"]').click();
  const sharpness = () => desk.evaluate(() => { const canvas = document.querySelector('#world-canvas'); return Math.round(canvas.width / canvas.clientWidth * 10) / 10; });
  await desk.locator('#world-quality').selectOption('sharp');
  assert.equal(await sharpness(), 2, 'Sharpest uses every screen pixel at once');
  await desk.locator('#world-quality').selectOption('light');
  assert.equal(await sharpness(), 1, 'Lighter applies at once');
  await desk.reload();
  assert.equal(await desk.evaluate(() => JSON.parse(localStorage.getItem('pip-studio-v1')).adventure.quality), 'light');
  assert.deepEqual(deskFaults, []);
  console.log('PASS studio navigation and review: dock stars, Back, scroll memory, deep links, dataset health, one-at-a-time review, undo, shortcuts, search and the on-demand world.');
} finally {
  await browser.close();
}
