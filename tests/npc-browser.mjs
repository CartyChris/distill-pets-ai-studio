import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { NPC_CHARACTERS } from '../src/npc-dialogue.js';
import { generateWorld } from '../src/world-engine.js';
import { importMemoryBank } from '../src/memory-engine.js';

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
const base = process.env.APP_URL || 'http://127.0.0.1:5173';
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.setDefaultNavigationTimeout(45000);
  const errors = [], requests = [];
  const stateKey = 'pip-studio-v1';
  page.on('pageerror', error => errors.push(error.message));

  await page.route('**/api/models', route => route.fulfill({ json: { models: [] } }));
  await page.route('https://openrouter.ai/api/v1/chat/completions', async route => {
    const request = route.request().postDataJSON();
    requests.push(request);
    const prompt = request.messages.at(-1).content;
    if (prompt === 'A reply to stop' || prompt === 'A reply to close') {
      await new Promise(resolve => setTimeout(resolve, 1800));
    }
    if (prompt === 'A reply to fail') {
      await route.fulfill({ status: 429, headers: { 'Access-Control-Allow-Origin': '*' } });
      return;
    }
    const content = 'Field reply to ' + prompt + (prompt === 'Check my claim' ? ' <img src=x onerror=alert(1)>' : '');
    await route.fulfill({
      contentType: 'text/event-stream',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: `data: ${JSON.stringify({ choices: [{ delta: { content }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
    }).catch(() => {});
  });
  await context.addInitScript(key => {
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      version: 1, mode: 'demo', tasks: [], lessons: [], agents: { milo: { model: 'test/milo' }, nova: { model: 'test/nova' } },
    }));
    const fetchImpl = window.fetch;
    window.npcAborts = 0;
    window.fetch = (input, init) => {
      if (String(input).endsWith('/v1/chat/completions')) {
        init.signal.addEventListener('abort', () => window.npcAborts++, { once: true });
      }
      return fetchImpl(input, init);
    };
  }, stateKey);

  async function go(name) {
    await page.getByRole('button', { name: 'All views', exact: true }).filter({ visible: true }).first().click();
    await page.locator('#modal').getByRole('button', { name, exact: true }).click();
  }
  const modal = page.locator('#modal');
  const state = () => page.evaluate(key => JSON.parse(localStorage.getItem(key)).npcConversations, stateKey);
  const talk = title => page.getByRole('button', { name: `Talk to ${title}`, exact: true });
  const characterMenu = () => page.getByRole('button', { name: /Meet characters/ }).click();
  const ai = () => modal.getByRole('button', { name: 'Chat with AI' }).click();
  const send = async text => {
    await modal.locator('#npc-question').fill(text);
    await modal.getByRole('button', { name: 'Send to OpenRouter' }).click();
  };
  const close = () => page.keyboard.press('Escape');

  await page.goto(base, { waitUntil: 'commit' });
  await page.getByRole('button', { name: 'All views', exact: true }).first().waitFor({ timeout: 60000 });
  await go('Open World');
  await characterMenu();
  assert.deepEqual(Object.keys(NPC_CHARACTERS).sort(), generateWorld().npcs.map(npc => npc.id).sort());
  assert.equal(await page.locator('#world-place-list [aria-label^="Talk to "]').count(), 7);

  for (const character of Object.values(NPC_CHARACTERS)) {
    await talk(character.title).focus();
    await page.keyboard.press('Enter');
    await modal.getByRole('heading', { name: character.title }).waitFor();
    await modal.getByRole('button', { name: character.topic, exact: true }).click();
    await modal.getByRole('log').getByText(character.tip, { exact: true }).waitFor();
    await modal.getByRole('button', { name: 'Give me a field exercise' }).click();
    await modal.getByRole('log').getByText(character.challenge, { exact: true }).waitFor();
    await modal.getByRole('button', { name: character.choices[0][0], exact: true }).click();
    await modal.getByRole('log').getByText(character.choices[0][1], { exact: true }).waitFor();
    await modal.getByText('Stamp earned', {exact:true}).waitFor();
    if (character === NPC_CHARACTERS.reviewer) {
      const [file] = await Promise.all([
        page.waitForEvent('download'), modal.getByRole('button', { name: 'Download trail chat' }).click(),
      ]);
      assert.match(await readFile(await file.path(), 'utf8'), /You: Run the timer and refresh/);
      if (process.env.NPC_SCREENSHOT) await page.screenshot({ path: process.env.NPC_SCREENSHOT });
    }
    await modal.getByRole('button', { name: character.action.label, exact: true }).waitFor();
    const bad = await modal.locator('button').evaluateAll(controls => controls.filter(button => {
      const rect = button.getBoundingClientRect();
      return rect.height < 44 || rect.left < 0 || rect.right > innerWidth;
    }).map(button => button.textContent));
    assert.deepEqual(bad, [], character.title + ' has phone-sized controls');
    await close();
    await modal.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), `Talk to ${character.title}`);
  }

  await talk(NPC_CHARACTERS.reviewer.title).click();
  await modal.getByText('7 / 7', {exact:true}).waitFor();
  const [cards] = await Promise.all([page.waitForEvent('download'), modal.getByRole('button',{name:'Save lesson deck'}).click()]);
  const deck = (await readFile(await cards.path(),'utf8')).trim().split('\n').map(line => JSON.parse(line));
  assert.equal(deck.length,7);
  assert.equal(deck[0].response,NPC_CHARACTERS.reviewer.tip);
  await ai();
  assert.equal(await modal.getByRole('button', { name: 'Send to OpenRouter' }).isDisabled(), true);
  await close();
  assert.deepEqual(requests, []);

  await page.getByRole('button', { name: 'Look at Pip the Reviewer', exact: true }).click();
  const bounds = await page.locator('#world-canvas').boundingBox();
  await page.touchscreen.tap(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2 - 25);
  await modal.getByRole('heading', { name: 'Pip the Reviewer' }).waitFor();
  await modal.getByRole('button', { name: 'Open the evaluation lab' }).click();
  await page.locator('#adventure-root').waitFor({ state: 'detached' });

  await go('Wilds');
  await page.getByText('Meet the Wilds characters', { exact: true }).click();
  await talk(NPC_CHARACTERS.archivist.title).click();
  await modal.getByRole('button', { name: 'Plan a source-checking outing' }).click();
  assert.match(await page.locator('#wilds-goal').inputValue(), /cite the specific passage/);
  assert.equal(await page.locator('#wilds-kind').inputValue(), 'research');
  assert.equal(requests.length, 0);

  await go('Settings');
  await page.locator('#api-key').fill('test-key-for-interception');
  await page.locator('[data-action="connect-key"]').click();
  await go('Open World');
  await characterMenu();
  await talk(NPC_CHARACTERS.reviewer.title).click();
  await ai();
  assert.equal(requests.length, 0);
  await send('Check my claim');
  await modal.getByText('Reply saved.').waitFor();
  assert.equal(await modal.locator('.npc-speech img').count(), 0);
  assert.equal(requests[0].model, 'test/milo');
  assert.equal(requests[0].messages.length, 2);
  assert.match(requests[0].messages[0].content, /Pip the Reviewer/);
  await send('What should I do next?');
  await modal.getByText('Reply saved.').waitFor();
  assert.deepEqual(requests[1].messages.map(message => message.role), ['system', 'user', 'assistant', 'user']);
  assert.equal(requests[1].messages[1].content, 'Check my claim');
  const [exchangeFile] = await Promise.all([
    page.waitForEvent('download'), modal.getByRole('button', { name: 'Export JSONL' }).click(),
  ]);
  const rows = await readFile(await exchangeFile.path(), 'utf8');
  assert.equal(importMemoryBank('pip.jsonl', rows).bank.entries.length, 2);
  assert.deepEqual(Object.keys(JSON.parse(rows.split('\n')[0])).sort(), ['prompt', 'response', 'source']);

  await send('A reply to fail');
  await modal.getByText(/could not complete a reply/).waitFor();
  assert.equal(await modal.locator('#npc-question').inputValue(), 'A reply to fail');
  assert.equal((await state()).reviewer.length, 2);

  await send('A reply to stop');
  await page.waitForFunction(() => document.querySelector('[data-npc-command="stop"]'));
  await modal.getByRole('button', { name: 'Stop reply' }).click();
  await modal.getByText(/Reply stopped/).waitFor();
  assert.equal(await page.evaluate(() => window.npcAborts), 1);
  assert.equal((await state()).reviewer.length, 2);
  await send('A reply to close');
  await modal.getByRole('button', { name: 'Stop reply' }).waitFor();
  await close();
  await modal.waitFor({ state: 'hidden' });
  await page.waitForFunction(() => window.npcAborts === 2);

  await talk(NPC_CHARACTERS.archivist.title).click();
  await ai();
  assert.equal(await modal.locator('.npc-player').count(), 0);
  await send('How do I follow an archive link?');
  await modal.getByText('Reply saved.').waitFor();
  assert.equal(requests.at(-1).messages.length, 2);
  assert.match(requests.at(-1).messages[0].content, /Sage the Archivist/);
  await close();

  await page.reload({ waitUntil: 'domcontentloaded' });
  await go('Open World');
  await characterMenu();
  await talk(NPC_CHARACTERS.reviewer.title).click();
  await ai();
  assert.equal(await modal.locator('.npc-player').count(), 2);
  await modal.locator('#npc-pet').selectOption('nova');
  assert.equal(await modal.locator('.npc-player').count(), 0);
  await modal.locator('#npc-pet').selectOption('milo');
  await modal.getByRole('button', { name: 'Clear saved replies' }).click();
  await modal.getByRole('button', { name: 'Remove saved exchanges' }).click();
  assert.equal((await state()).reviewer.length, 0);
  assert.equal((await state()).archivist.length, 1);
  assert.deepEqual(errors, []);
  console.log('PASS: 7 offline conversations and exercises, keyboard focus return, phone tap, two action handoffs, explicit AI send, scoped multi-turn context, stream cancel, failure retry, escaped replies, reload, and clear.');
} finally {
  await browser.close();
}
