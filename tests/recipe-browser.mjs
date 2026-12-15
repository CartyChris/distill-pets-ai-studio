import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
const b = await chromium.launch({ args: ['--no-sandbox'] });
try {
  const page = await b.newPage({ viewport: { width: 390, height: 844 }, offline: true });
  page.setDefaultTimeout(5000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.goto(pathToFileURL(process.cwd() + '/build/Distill-Pets-Studio.html').href);
  await page
    .getByRole('button', { name: 'All views', exact: true })
    .filter({ visible: true })
    .first()
    .click();
  await page.locator('dialog [data-page="garden"]').click();
  const click = (id) =>
    page
      .locator('[data-action="garden-' + id + '"]')
      .first()
      .click();
  const garden = () => page.evaluate(() => JSON.parse(localStorage.getItem('pip-studio-v1')).garden);
  await click('create');
  await page.locator('#garden-template summary').click();
  await click('template');
  assert.equal((await garden()).rows.length, 2);
  await click('train');
  await click('variants');
  await page.selectOption('#garden-count', '1');
  await click('teacher');
  await click('chat');
  await page.fill(
    '#garden-manual',
    JSON.stringify([{ prompt: 'Where would you spot a shrimp?', response: 'On a reef.' }]),
  );
  await click('manual');
  let g = await garden();
  assert.equal(g.rows.length, 3);
  assert.equal(g.rows[2].group, g.rows[0].group);
  await click('create');
  await click('recipe-extract');
  await page.setInputFiles('#garden-sourcefile', {
    name: 'notes.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from('My source passage'),
  });
  await page.waitForFunction(() => document.querySelector('#garden-seed').value.includes('source passage'));
  await page.evaluate(() => {
    document.documentElement.setAttribute('data-lesson-inbox', '');
    window.fetch = async (url, args) => {
      if (url !== '/relay') throw Error('Unexpected endpoint');
      const { action, code } = JSON.parse(args.body);
      if (!/^[a-f0-9]{32}$/.test(code)) throw Error('bad code');
      return Response.json(
        action === 'delete'
          ? { deleted: true }
          : {
              rows: [{ prompt: 'What time?', response: '3 pm', source: 'Private lesson', decision: 'train' }],
            },
      );
    };
  });
  await click('create');
  await page.fill('#garden-code', 'a'.repeat(32));
  await click('collect');
  await page.getByText('What time?', { exact: true }).waitFor();
  assert.equal((await garden()).rows[3].decision, 'pending');
  await click('remove');
  await page.getByText(/Deleted the remote draft/).waitFor();
  assert.equal((await garden()).rows.length, 4);
  assert.deepEqual(errors, []);
  console.log(
    'PASS table, template expansion, reviewed variant family, Markdown notes, manual chat and mock private inbox → pending → delete',
  );
} finally {
  await b.close();
}
