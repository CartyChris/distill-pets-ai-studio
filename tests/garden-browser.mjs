import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
const browser = await chromium.launch();
try {
  const base = process.env.APP_URL || 'http://127.0.0.1:5194';
  const p = await browser.newPage({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    acceptDownloads: true,
  });
  p.setDefaultTimeout(10000);
  const errors = [],
    calls = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.route('**/api/models', (r) => r.fulfill({ json: { models: [] } }));
  const pair = [
    { prompt: 'What feeds the river?', response: 'Snowmelt.' },
    { prompt: 'When is the thaw?', response: 'In spring.' },
  ];
  await p.route('https://api.anthropic.com/**', (r) => {
    const request = r.request();
    calls.push(request.postDataJSON());
    assert.equal(request.headers()['x-api-key'], 'garden-secret');
    const text = JSON.stringify(
      calls.length === 1 ? pair : pair.map((_, i) => ({ id: i + 1, score: 4, note: 'Check the season.' })),
    );
    return r.fulfill({ json: { content: [{ type: 'text', text }], stop_reason: 'end_turn' } });
  });
  await p.goto(base);
  const open = async () => {
    await p.locator('[data-action="views"]:visible').first().click();
    await p.locator('dialog [data-page="garden"]').click();
  };
  const click = (id) =>
    p
      .locator('[data-action="garden-' + id + '"]')
      .first()
      .click();
  const get = () => p.evaluate(() => JSON.parse(localStorage.getItem('pip-studio-v1')));
  const zipped = async (id) => {
    const [f] = await Promise.all([p.waitForEvent('download'), click(id)]);
    return unzipSync(await readFile(await f.path()));
  };
  const fits = async () =>
    assert.equal(
      await p.evaluate(
        () =>
          document.documentElement.scrollWidth <= innerWidth &&
          document.querySelector('.dataset-garden').scrollHeight <=
            document.querySelector('.dataset-garden').clientHeight + 1 &&
          Array.from(document.querySelectorAll('.dataset-garden button')).every(
            (n) => n.getBoundingClientRect().right <= innerWidth + 1,
          ),
      ),
      true,
    );
  await open();
  await fits();
  await p.fill('#garden-goal', 'Understand a watershed.');
  await p.fill('#garden-seed', 'Spring snowmelt feeds this river.');
  await p.selectOption('#garden-count', '2');
  await click('teacher');
  await p.selectOption('#garden-provider', 'anthropic');
  await p.fill('#garden-model', 'test-teacher');
  await click('preview');
  await fits();
  assert.equal(calls.length, 0);
  const preview = JSON.parse(await p.locator('#garden-preview').textContent());
  assert.match(preview.body.messages[0].content, /snowmelt/);
  await p.fill('#garden-key', 'garden-secret');
  await click('send');
  await p.locator('[data-action="garden-judge"]').waitFor();
  assert.deepEqual(calls[0], preview.body);
  await click('judge');
  await click('preview');
  await p.fill('#garden-key', 'garden-secret');
  await click('send');
  await p.getByText('Check the season.', { exact: false }).first().waitFor();
  await fits();
  assert.ok((await get()).garden.rows.every((r) => r.decision === 'pending'));
  await click('train');
  await p.locator('[data-action="garden-hold"]').last().click();
  await click('pack');
  await fits();
  await p.fill('#garden-candidate', 'Use one accurate sentence.');
  const files = await zipped('download');
  assert.deepEqual(JSON.parse(strFromU8(files['reviewed.jsonl'])), pair[0]);
  assert.deepEqual(JSON.parse(strFromU8(files['heldout.jsonl'])), pair[1]);
  assert.ok(files['mlx_train.py'] && files['gguf_coach.py'] && files['teacher.py']);
  assert.doesNotMatch(strFromU8(files['examples.jsonl']), /thaw/);
  assert.doesNotMatch(JSON.stringify(await get()), /garden-secret/);
  await click('bank');
  assert.equal((await get()).banks[0].entries.length, 1);
  assert.equal((await get()).banks[0].enabled, false);
  await p.selectOption('#garden-target', 'coach');
  await p.fill('#garden-original', 'Answer in detail.');
  await p.fill('#garden-alternative', 'Use one word.');
  const coach = await zipped('download');
  assert.equal(strFromU8(coach['original.txt']), 'Answer in detail.');
  assert.match(
    strFromU8(coach['START-HERE.md']),
    /--original-prompt-file original.txt --candidate alternative.txt/,
  );
  const original = { rows: 1, completed: 0, exact_match_rate: 0, lexical_f1: 0 };
  const report = {
    schema_version: 1,
    command: 'coach',
    status: 'incomplete',
    held_out: { original, candidate: { ...original, completed: 1 } },
  };
  await p.setInputFiles('#garden-report', {
    name: 'report.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(report)),
  });
  await p.getByText('Incomplete comparison.', { exact: false }).waitFor();
  await p.reload();
  await open();
  await click('review');
  await p.locator('[data-action="garden-edit"]').first().click();
  await p.fill('#garden-edit-response', 'Rain and snow.');
  await click('save-edit');
  assert.equal((await get()).garden.rows[0].decision, 'pending');
  await click('teacher');
  await p.selectOption('#garden-provider', 'custom');
  await p.fill('#garden-model', 'custom-id');
  await p.fill('#garden-executable', '/opt/teachers/helper');
  await click('preview');
  const teacher = await zipped('terminal');
  assert.equal(JSON.parse(strFromU8(teacher['teacher-settings.json'])).executable, '/opt/teachers/helper');
  assert.match(strFromU8(teacher['teacher-input.txt']), /snowmelt/);
  assert.doesNotMatch(strFromU8(teacher['teacher-input.txt']), /When is the thaw/);
  const settings = JSON.parse(strFromU8(teacher['teacher-settings.json']));
  const payload = {
    settings,
    prompt: strFromU8(teacher['teacher-input.txt']),
    text: JSON.stringify([
      { prompt: 'Spring?', response: 'March.' },
      { prompt: 'Autumn?', response: 'September.' },
    ]),
  };
  const upload = (body) =>
    p.setInputFiles('#garden-return', {
      name: 'teacher-output.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(body)),
    });
  await upload({ ...payload, prompt: 'another seed' });
  await p.getByText(/does not match this preview/).waitFor();
  assert.equal((await get()).garden.rows.length, 2);
  await upload(payload);
  await p.getByText('Spring?', { exact: true }).waitFor();
  assert.equal((await get()).garden.rows.length, 4);
  assert.equal(calls.length, 2);
  assert.deepEqual(errors, []);
  console.log(
    'PASS staged model preview, exact payload, advisory judge, review, holdout separation, editing, CLI and phone layout',
  );
} finally {
  await browser.close();
}
