import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const url = process.env.APP_URL || 'http://127.0.0.1:5198';
try {
  const desktop = await browser.newPage({ viewport: { width: 1350, height: 900 } });
  await desktop.route('**/api/models', route => route.fulfill({ json: { models: [] } }));
  await desktop.goto(url, { waitUntil: 'domcontentloaded' });
  await desktop.getByRole('button', { name: 'All views', exact: true }).waitFor();
  await desktop.keyboard.press('Control+k');
  const search = desktop.getByRole('searchbox', { name: 'Find a view' });
  assert.equal(await search.evaluate(input => input === document.activeElement), true);
  await search.fill('training feedback');
  const dialog = desktop.getByRole('dialog');
  assert.deepEqual(await dialog.locator('[data-page]:visible').allTextContents(), ['Teaching workshop']);
  await search.press('ArrowDown');
  assert.equal(await dialog.getByRole('button', { name: 'Teaching workshop', exact: true }).evaluate(button => button === document.activeElement), true);
  await desktop.keyboard.press('ArrowUp');
  await search.press('Enter');
  assert.equal(await dialog.isVisible(), false);
  await desktop.getByRole('heading', { name: 'The teaching workshop', exact: true, level: 1 }).waitFor();

  const mobile = await browser.newPage({ viewport: { width: 320, height: 700 }, isMobile: true, hasTouch: true });
  await mobile.route('**/api/models', route => route.fulfill({ json: { models: [] } }));
  await mobile.goto(url, { waitUntil: 'domcontentloaded' });
  await mobile.getByRole('button', { name: 'All views', exact: true }).click();
  const mobileSearch = mobile.getByRole('searchbox', { name: 'Find a view' });
  assert.equal(await mobileSearch.evaluate(input => getComputedStyle(input).fontSize), '16px');
  await mobileSearch.fill('unmatched-terms-here');
  await mobile.getByText('No matching views.', { exact: false }).waitFor();
  assert.equal(await mobile.getByRole('dialog').locator('[data-page]:visible').count(), 0);
  await mobileSearch.fill('postcard');
  await mobile.getByRole('dialog').getByRole('button', { name: 'Open World', exact: true }).click();
  await mobile.getByRole('heading', { name: 'The Living Wilds', exact: false }).waitFor();
  assert.ok(await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  console.log('PASS searchable view directory: desktop shortcut and focus, keyboard selection, phone search, empty results, and Wilds navigation.');
} finally {
  await browser.close();
}
