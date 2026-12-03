import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import { createLocalModelGateway } from '../../desktop/local-models.mjs';
import { createRequestHandler } from '../http.mjs';

async function serve(testContext, handler) {
  const server = http.createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  testContext.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${server.address().port}`;
}

test('desktop discovers namespaced model IDs and proxies real localhost JSON and SSE', async t => {
  const observed = [];
  const endpoint = new URL(await serve(t, async (req, res) => {
    let body = '';
    for await (const part of req) body += part;
    observed.push({ path: req.url, bearer: req.headers.authorization, body: body ? JSON.parse(body) : null });
    if (req.url === '/v1/models') {
      res.writeHead(200, {'Content-Type':'application/json'});
      res.end(JSON.stringify({data:[{id:'qwen2.5:7b'}, {id:'bad model id'}, {id:'qwen2.5:7b'}]}));
    } else if (observed.at(-1).body.stream) {
      res.writeHead(200, {'Content-Type':'text/event-stream'});
      res.end('data: {"choices":[{"delta":{"content":"A fox"}}]}\n\ndata: [DONE]\n\n');
    } else {
      res.writeHead(200, {'Content-Type':'application/json'});
      res.end(JSON.stringify({ model:'untagged',choices:[{message:{content:'Local answer'},finish_reason:'stop'}],usage:{total_tokens:14} }));
    }
  }));
  const token = 'desktop-test-token';
  const local = createLocalModelGateway({ ports:{ollama:Number(endpoint.port),unsloth:Number(endpoint.port)} });
  const publicHandler = async () => ({ statusCode:404, body:'{}' });
  const url = await serve(t, await createRequestHandler({handler:publicHandler, desktopApi:local, desktopToken:token}));
  const request = (path, body, overrides = {}) => fetch(url + path, {
    method:'POST', headers:{'Content-Type':'application/json','X-Distill-Desktop':token,...overrides}, body:JSON.stringify(body),
  });
  assert.equal((await request('/api/desktop/models', {}, {'X-Distill-Desktop':'wrong'})).status, 403);
  assert.equal((await request('/api/desktop/models', {}, {Origin:'https://other.test'})).status, 403);
  assert.deepEqual(observed, []);
  const catalog = await (await request('/api/desktop/models',{unslothKey:'local-key'})).json();
  assert.deepEqual(catalog.models.map(model => model.id), ['ollama:qwen2.5:7b','unsloth:qwen2.5:7b']);
  const messages = [{role:'user',content:'Say hello'}];
  const answer = await (await request('/api/desktop/complete', {model:'unsloth:qwen2.5:7b', messages, key:'local-key'})).json();
  assert.equal(answer.text, 'Local answer');
  assert.equal(answer.model, 'unsloth:qwen2.5:7b');
  assert.equal(observed.at(-1).bearer, 'Bearer local-key');
  assert.equal(observed.at(-1).body.model, 'qwen2.5:7b');
  const stream = await request('/api/desktop/stream', {model:'ollama:qwen2.5:7b', messages, key:'do-not-forward'});
  assert.match(stream.headers.get('content-type'), /text\/event-stream/);
  assert.match(await stream.text(), /A fox/);
  assert.equal(observed.at(-1).bearer, undefined);
  const before = observed.length;
  for (const model of ['openai/gpt', 'ollama:https://remote.example', 'unsloth:../secret']) {
    assert.equal((await request('/api/desktop/complete',{model,messages})).status, 400);
  }
  assert.equal(observed.length, before);
  const publicURL = await serve(t, await createRequestHandler({handler:publicHandler}));
  assert.equal((await fetch(`${publicURL}/api/desktop/models`, {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,404);
});

test('provider redirects and bad responses are not accepted', async t => {
  let calls = 0;
  const endpoint = new URL(await serve(t, (req, res) => {
    calls++;
    res.writeHead(302, {Location:'/redirect-target'});
    res.end();
  }));
  const gateway = createLocalModelGateway({ports:{ollama:Number(endpoint.port)}});
  const result = await gateway({ method:'POST', path:'/api/desktop/complete', body:{model:'ollama:test',messages:[{role:'user',content:'Hello'}]} });
  assert.equal(result.status, 502);
  assert.equal(calls, 1);
});
