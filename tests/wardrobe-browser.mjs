import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: ['--no-sandbox'],
});
const target = process.env.APP_URL || 'http://127.0.0.1:5194';
const captures = process.env.WARDROBE_SCREENSHOTS;
const errors = [];
const outfits = ['trail-hat', 'moon-pin', 'rain-cape'];

async function openView(page, name) {
  await page.getByRole('button', { name: 'All views', exact: true }).filter({ visible: true }).click();
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
}

async function avatarPixels(canvas) {
  return canvas.evaluate(element => {
    const pixels = element.getContext('2d').getImageData(0, 0, element.width, element.height).data;
    let opaque = 0;
    let clipped = 0;
    for (let y = 0; y < element.height; y++) {
      for (let x = 0; x < element.width; x++) {
        if (!pixels[(y * element.width + x) * 4 + 3]) continue;
        opaque++;
        if (x === 0 || y === 0 || x === element.width - 1 || y === element.height - 1) clipped++;
      }
    }
    return { opaque, clipped, bitmap: element.toDataURL() };
  });
}

try {
  const phone = await browser.newContext({
    viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true,
    reducedMotion: 'reduce', acceptDownloads: true,
  });
  await phone.route('**/api/models', route => route.fulfill({ json: { models: [] } }));
  const page = await phone.newPage();
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(target, { waitUntil: 'domcontentloaded' });
  await openView(page, 'Customize');
  await page.locator('#custom-species-milo').selectOption('red-panda');
  await page.locator('#custom-skin-milo').selectOption('pixel');

  const wardrobe = page.locator('.wardrobe-card').filter({ has: page.locator('#custom-species-milo') });
  const tile = outfit => wardrobe.locator(`[data-outfit="${outfit}"]`);
  const plain = await avatarPixels(tile('none').locator('canvas'));
  assert.equal(plain.clipped, 0);
  assert.ok(plain.opaque > 500);
  const painted = new Set([plain.bitmap]);
  for (const outfit of outfits) {
    const tilePixels = await avatarPixels(tile(outfit).locator('canvas'));
    assert.equal(tilePixels.clipped, 0, `Red panda ${outfit} fits the native sprite`);
    assert.ok(tilePixels.opaque > 500);
    painted.add(tilePixels.bitmap);
    await tile(outfit).click();
    assert.equal(await tile(outfit).getAttribute('aria-pressed'), 'true');
    assert.equal(await wardrobe.locator('.wardrobe-stage canvas').getAttribute('data-outfit-preview'), outfit);
  }
  assert.equal(painted.size, 4, 'All three accessories change the actual red panda pixels');
  if (captures) {
    await mkdir(captures, { recursive: true });
    await wardrobe.locator('.wardrobe-stage').screenshot({ path: path.join(captures, 'red-panda-rain-cape.png') });
    await tile('moon-pin').screenshot({ path: path.join(captures, 'red-panda-moon-pin.png') });
    await tile('trail-hat').screenshot({ path: path.join(captures, 'red-panda-trail-hat.png') });
  }
  await page.reload({ waitUntil: 'domcontentloaded' });
  await openView(page, 'Customize');
  assert.equal(await page.locator('#custom-species-milo').inputValue(), 'red-panda');
  assert.equal(await tile('rain-cape').getAttribute('aria-pressed'), 'true');

  await page.getByRole('button', { name: 'Personalities & field kit', exact: true }).click();
  const field = page.getByRole('dialog').locator('[data-field-companion="milo"]');
  assert.equal(await field.getByLabel('Pixel pet species').inputValue(), 'red-panda');
  const fieldWardrobe = field.locator('[data-field-wardrobe]');
  assert.match(await fieldWardrobe.locator('summary').innerText(), /12 looks/);
  await fieldWardrobe.locator('summary').click();
  const pinCanvas = await fieldWardrobe.locator('[data-outfit="moon-pin"] canvas').elementHandle();
  await page.waitForFunction(element =>
    element.getContext('2d').getImageData(6, 10, 24, 34).data.some(Boolean), pinCanvas);
  await fieldWardrobe.locator('[data-outfit="moon-pin"]').click();
  assert.equal(await fieldWardrobe.locator('[data-outfit="moon-pin"]').getAttribute('aria-pressed'), 'true');
  await page.getByRole('button', { name: 'Close dialog', exact: true }).click();

  await openView(page, 'Settings');
  const downloaded = page.waitForEvent('download');
  await page.locator('[data-action="backup"]').click();
  const backupPath = await (await downloaded).path();
  const backup = JSON.parse(await readFile(backupPath, 'utf8'));
  assert.equal(backup.agents.milo.pet, 'red-panda');
  assert.equal(backup.agents.milo.outfit, 'moon-pin');

  const fresh = await browser.newContext({ reducedMotion: 'reduce' });
  await fresh.route('**/api/models', route => route.fulfill({ json: { models: [] } }));
  const restored = await fresh.newPage();
  restored.on('pageerror', error => errors.push(error.message));
  await restored.goto(target, { waitUntil: 'domcontentloaded' });
  await openView(restored, 'Settings');
  await restored.locator('#import-file').setInputFiles(backupPath);
  await restored.getByRole('dialog').locator('[data-action="import-confirm"]').click();
  await openView(restored, 'Customize');
  assert.equal(await restored.locator('#custom-species-milo').inputValue(), 'red-panda');
  assert.equal(await restored.locator('.wardrobe-card [data-owner="milo"][data-outfit="moon-pin"]').getAttribute('aria-pressed'), 'true');
  assert.deepEqual(errors, []);
  console.log('PASS red panda and three drawn accessories in mobile Customize, Field Kit, reload and workspace backup/restore.');
} finally {
  await browser.close();
}
