import assert from 'node:assert/strict';
import { callProvider, listOpenAI, providerRequest } from '../src/course-providers.js';

let call;
let payload;
let status = 200;
globalThis.fetch = async (url, options) => {
  call = { url, ...options, body: options.body && JSON.parse(options.body) };
  return Response.json(payload, { status });
};
const { signal } = new AbortController();

payload = { data: [{ id: 'whisper-1' }, { id: 'gpt-example' }, { id: 'whisper-1' }, {}] };
assert.deepEqual(await listOpenAI('openai-key', signal), ['gpt-example', 'whisper-1']);
assert.equal(call.url, 'https://api.openai.com/v1/models');
assert.equal(call.headers.Authorization, 'Bearer openai-key');
assert.equal(call.redirect, 'error');
assert.equal(call.signal, signal);

const openai = providerRequest('openai', 'custom-model-id', 'Original prompt');
assert.equal(openai.destination, 'https://api.openai.com/v1/responses');
payload = {
  status: 'completed',
  output: [
    { type: 'reasoning', summary: [{ text: 'private' }] },
    { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Generated text' }] },
  ],
};
assert.equal(await callProvider(openai, 'openai-key', signal), 'Generated text');
assert.deepEqual(call.body, openai.body);
assert.equal(call.body.store, false);
assert.equal(call.headers.Authorization, 'Bearer openai-key');
assert.equal(call.credentials, 'omit');
assert.equal(call.redirect, 'error');
assert.equal(call.signal, signal);
assert.ok(!JSON.stringify(openai).includes('openai-key'));

payload = { ...payload, status: 'incomplete' };
await assert.rejects(callProvider(openai, 'openai-key'), /did not complete/);
payload = {
  status: 'completed',
  output: [{ type: 'message', role: 'assistant', content: [{ type: 'refusal' }] }],
};
await assert.rejects(callProvider(openai, 'openai-key'), /declined/);
await assert.rejects(
  callProvider({ ...openai, destination: 'https://example.org' }, 'openai-key'),
  /destination/,
);
await assert.rejects(callProvider(openai, ''), /valid OpenAI API key/);
status = 429;
payload = { error: { message: 'should not be reflected' } };
await assert.rejects(callProvider(openai, 'openai-key'), /HTTP 429/);
status = 200;
await assert.rejects(callProvider(openai, 'openai-key'), /returned an error/);

const router = providerRequest('openrouter', 'openrouter/free', 'Original prompt');
payload = { choices: [{ finish_reason: 'stop', message: { content: 'Router text' } }] };
assert.equal(await callProvider(router, 'router-key'), 'Router text');
assert.equal(call.url, 'https://openrouter.ai/api/v1/chat/completions');
assert.equal(call.headers.Authorization, 'Bearer router-key');
assert.deepEqual(call.body, router.body);
payload.choices[0].finish_reason = 'length';
await assert.rejects(callProvider(router, 'router-key'), /did not complete/);

payload = { text: 'Local text', finishReason: 'stop' };
const ollama = providerRequest('local', 'ollama:llama3.2', 'Original prompt');
assert.equal(await callProvider(ollama, 'unsloth-key'), 'Local text');
assert.equal(call.url, '/api/desktop/complete');
assert.equal(call.credentials, 'same-origin');
assert.deepEqual(call.body, ollama.body);
assert.equal(call.headers.Authorization, undefined);
const unsloth = providerRequest('local', 'unsloth:local-gguf', 'Original prompt');
assert.equal(await callProvider(unsloth, 'unsloth-key'), 'Local text');
assert.deepEqual(call.body, { ...unsloth.body, key: 'unsloth-key' });
assert.ok(!JSON.stringify(unsloth).includes('unsloth-key'));
assert.equal(call.headers.Authorization, undefined);
payload.finishReason = 'length';
await assert.rejects(callProvider(unsloth, ''), /did not complete/);
assert.throws(() => providerRequest('local', 'invalid', 'Original prompt'), /Choose an Ollama/);
assert.throws(() => providerRequest('toString', 'model', 'Original prompt'), /provider/);
console.log('Course provider tests passed.');
