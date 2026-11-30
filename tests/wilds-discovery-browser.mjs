import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
try {
  const page = await browser.newPage({ viewport: { width: 393, height: 852 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(7000);
  const errors = [], inference = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(/\/api\/(?:complete|v1\/chat\/completions)\b/, route => {
    inference.push(route.request().url());
    return route.abort();
  });
  await page.addInitScript(() => {
    if (localStorage.getItem('pip-studio-v1')) return;
    localStorage.setItem('pip-studio-v1', JSON.stringify({
      version: 1, mode: 'demo', tasks: [], lessons: [],
      agents: { milo: { model: '' }, nova: { model: '' } },
      wilds: {
        biome: 'archive', selected: 'teaching-outing',
        records: [{
          id: 'teaching-outing', kind: 'teach', biome: 'archive', agent: 'milo', student: 'nova',
          status: 'complete', text: '===STOP: Open book===\nStored teacher passage.',
        }],
      },
    }));
  });
  const go = () => page.locator('nav [data-page="wilds"]').filter({ visible: true }).first().click();
  await page.goto(process.env.APP_URL || 'http://127.0.0.1:5198');
  await go();
  const guide = page.getByRole('region', { name: 'Field guide' });
  assert.match(await guide.innerText(), /0 of 12/);
  await guide.getByRole('button', { name: 'Open book', exact: true }).focus();
  await page.keyboard.press('Enter');
  const modal = page.locator('#modal');
  assert.match(await modal.innerText(), /New discovery/);
  assert.match(await modal.innerText(), /Stored teacher passage/);
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Open book, discovered');

  await page.locator('[data-action="wilds-biome"][data-biome="coast"]').click();
  assert.equal(await page.locator('[data-wilds-scene]').getAttribute('data-biome'), 'coast');
  for (const title of ['Seashell', 'Tide pool', 'Lighthouse']) {
    await guide.getByRole('button', { name: title, exact: true }).click();
    assert.match(await modal.innerText(), /New discovery/);
    await modal.getByRole('button', { name: 'Keep walking' }).click();
  }
  assert.match(await guide.innerText(), /4 of 12 discoveries · Crystal coast complete/);
  assert.equal(await guide.locator('button').evaluateAll(buttons => buttons.every(button => {
    const rect = button.getBoundingClientRect();
    return rect.height >= 44 && rect.width >= 44 && rect.right <= innerWidth && rect.left >= 0;
  })), true);

  await guide.getByRole('button', { name: 'Seashell, discovered', exact: true }).click();
  assert.match(await modal.innerText(), /Already in your field guide/);
  await page.keyboard.press('Escape');
  await page.reload();
  await go();
  assert.match(await guide.innerText(), /4 of 12 discoveries · Crystal coast complete/);
  await page.locator('[data-action="wilds-select"][data-id="teaching-outing"]').click();
  assert.equal(await page.locator('[data-wilds-scene]').getAttribute('data-biome'), 'archive');
  assert.deepEqual(inference, []);
  assert.deepEqual(errors, []);
  console.log('PASS: Wilds discovery in Chromium, keyboard focus return, 44px phone controls, older teaching passage, biome preview and save reload, zero model requests.');
} finally {
  await browser.close();
}
