import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { startServer } from '../portable/server.mjs';
import { createLocalModelGateway } from '../desktop/local-models.mjs';

const calls = [];
const mock = http.createServer(async (request, response) => {
  if (request.url === '/v1/models') {
    response.writeHead(200, {'Content-Type':'application/json'});
    response.end(JSON.stringify({data:[{id:'fixture-model'}]}));
    return;
  }
  if (request.url !== '/v1/chat/completions') { response.writeHead(404).end(); return; }
  let raw = '';
  for await (const chunk of request) raw += chunk;
  const body = JSON.parse(raw);
  calls.push({ body, auth:request.headers.authorization });
  if (body.stream) {
    response.writeHead(200, {'Content-Type':'text/event-stream'});
    response.write('data: {"choices":[{"delta":{"content":"Ollama stream result."}}]}\n\n');
    response.end('data: {"choices":[{"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  } else {
    response.writeHead(200, {'Content-Type':'application/json'});
    response.end(JSON.stringify({choices:[{message:{content:'Unsloth full answer.'},finish_reason:'stop'}]}));
  }
});
mock.listen(0, '127.0.0.1');
await once(mock, 'listening');
const token = 'browser-desktop-fixture-token';
const localPort = mock.address().port;
const server = await startServer({host:'127.0.0.1',port:0,desktopApi:createLocalModelGateway({ports:{ollama:localPort,unsloth:localPort}}),desktopToken:token});
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined});
  const page = await browser.newPage({viewport:{width:1260,height:850}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  let cloud = 0;
  await page.route('https://openrouter.ai/**', route => { cloud++; return route.abort(); });
  await page.route(`${origin}/api/**`, route => route.continue({headers:{...route.request().headers(),'x-distill-desktop':token}}));
  await page.addInitScript(() => {
    const status = {state:'local',message:'Saved on this Mac.'};
    window.distillDesktop = {
      readWorkspace:() => sessionStorage.getItem('desktop-fixture-workspace'),
      saveWorkspace(value) { sessionStorage.setItem('desktop-fixture-workspace', value); return Promise.resolve(status); },
      syncStatus:async () => status,
      onWorkspaceUpdate(callback) { window.simulateDesktopSync = callback; return () => {}; },
    };
  });
  await page.goto(origin);
  await page.locator('.sidebar [data-page="settings"]').click();
  await page.locator('#desktop-unsloth-key').fill('test-local-secret');
  await page.getByRole('button',{name:'Refresh local models'}).click();
  await page.locator('#model-milo option[value="unsloth:fixture-model"]').waitFor({state:'attached'});
  await page.locator('#model-milo').selectOption('unsloth:fixture-model');
  await page.locator('#model-nova').selectOption('ollama:fixture-model');
  await page.locator('.sidebar [data-page="workspace"]').click();
  await page.locator('#deep-work').uncheck();
  await page.locator('#task-input').fill('Make up a harmless note about red pandas.');
  await page.locator('[data-action="send"]').click();
  await page.getByText('Unsloth full answer.',{exact:true}).first().waitFor();
  assert.equal(calls.length,1);
  assert.equal(calls[0].auth,'Bearer test-local-secret');
  assert.equal(calls[0].body.model,'fixture-model');
  const workspace = await page.evaluate(() => sessionStorage.getItem('desktop-fixture-workspace'));
  assert.ok(workspace && !workspace.includes('test-local-secret'));

  await page.locator('.sidebar [data-page="chat"]').click();
  await page.locator('#conversation-agent').selectOption('nova');
  await page.locator('#conversation-input').fill('Tell me about a moonlit trail.');
  await page.locator('[data-action="chat-send"]').click();
  await page.getByText('Ollama stream result.',{exact:true}).first().waitFor();
  assert.equal(calls.length,2);
  assert.equal(calls[1].auth,undefined);
  assert.equal(calls[1].body.stream,true);

  await page.evaluate(() => {
    const next = JSON.parse(sessionStorage.getItem('desktop-fixture-workspace'));
    next.agents.nova.name = 'Synced Nova';
    window.simulateDesktopSync(JSON.stringify(next), () => {window.desktopSyncAccepted = true;});
  });
  await page.waitForFunction(() => window.desktopSyncAccepted === true);
  await page.locator('.sidebar [data-page="settings"]').click();
  assert.match(await page.locator('label[for="model-nova"]').textContent(), /Synced Nova/);
  assert.equal(cloud,0,'local sessions never requested OpenRouter');
  assert.deepEqual(errors,[]);
  console.log('PASS desktop browser: model discovery, independent local engines, authenticated task, actual SSE conversation, sync update and no cloud calls or persisted API keys.');
} finally {
  await browser?.close();
  server.closeAllConnections();
  server.close();
  mock.closeAllConnections();
  mock.close();
}
