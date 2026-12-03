import { LOCAL_PROVIDERS, parseLocalModel } from '../src/local-model-id.js';

const JSON_LIMIT = 3 * 1024 * 1024;
const STREAM_LIMIT = 8 * 1024 * 1024;
const localError = (error, status = 502) => Response.json({ error }, { status });
const validKey = key => typeof key === 'string' && /^[!-~]{1,512}$/.test(key);

function boundedBody(body, limit) {
  let size = 0;
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      size += chunk.byteLength;
      if (size > limit) controller.error(new Error('Local model response exceeded the size limit.'));
      else controller.enqueue(chunk);
    },
  }));
}

async function readResponse(response) {
  if (!response.body) throw new Error('Missing provider response.');
  return new Response(boundedBody(response.body, JSON_LIMIT)).json();
}

function connectionMessage(name, status) {
  if (status === 401 || status === 403) return `${name} requires a valid local API key. Check Settings.`;
  if (status === 404) return `${name} could not find that model. Start or load it, then refresh Local models.`;
  if (status === 429 || status === 503) return `${name} is busy. Wait for it to finish loading or generating, then try again.`;
  if (status === 400 || status === 422) return `${name} rejected the request. Check the model supports text chat, or shorten your input.`;
  return `${name} returned an unusable response. Check that its local server is running.`;
}

export function createLocalModelGateway({ ports = {} } = {}) {
  const profiles = Object.fromEntries(Object.entries(LOCAL_PROVIDERS).map(([provider, preset]) => {
    const port = Number(ports[provider] || preset.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new TypeError(`Invalid ${preset.name} port.`);
    return [provider, { ...preset, base: `http://127.0.0.1:${port}/v1` }];
  }));

  const call = (provider, endpoint, { key, body, signal, timeout }) => {
    const headers = { Accept: body?.stream ? 'text/event-stream' : 'application/json' };
    if (provider === 'unsloth' && validKey(key)) headers.Authorization = `Bearer ${key}`;
    if (body) headers['Content-Type'] = 'application/json';
    const deadline = AbortSignal.timeout(timeout);
    return fetch(profiles[provider].base + endpoint, {
      method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
      redirect: 'error', signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
  };

  async function discover(provider, key, signal) {
    const { name } = profiles[provider];
    try {
      const response = await call(provider, '/models', { key, signal, timeout: 6500 });
      if (!response.ok) {
        await response.body?.cancel();
        return { provider, models: [], message: connectionMessage(name, response.status) };
      }
      const body = await readResponse(response);
      if (!Array.isArray(body?.data)) throw new Error('Invalid model catalog.');
      const available = new Map();
      for (const model of body.data.slice(0, 5000)) {
        const id = typeof model?.id === 'string' ? `${provider}:${model.id}` : '';
        if (parseLocalModel(id) && !available.has(id)) available.set(id, { id, name: `${name} · ${model.id}`, provider });
        if (available.size >= 150) break;
      }
      const models = [...available.values()];
      return { provider, models, message: models.length ? `${models.length} models found` : `Connected. Load or install a model in ${name}.` };
    } catch {
      return { provider, models: [], message: `Could not reach ${name}. Start its local server and refresh.` };
    }
  }

  return async function localModels({ method, path, body: input, signal }) {
    const isStream = path === '/api/desktop/stream';
    const isCatalog = path === '/api/desktop/models';
    if (!isStream && !isCatalog && path !== '/api/desktop/complete') return localError('Not found.', 404);
    if (method !== 'POST') return Response.json({ error:'Method not allowed.' }, { status:405, headers:{ Allow:'POST' } });
    if (isCatalog) {
      const results = await Promise.all(Object.keys(profiles).map(provider => discover(provider, input?.unslothKey, signal)));
      return Response.json({ models: results.flatMap(row => row.models), providers: results.map(({ provider, message }) => ({ provider, message })) });
    }
    const model = parseLocalModel(input?.model);
    if (!model) return localError('Choose an Ollama or Unsloth Studio model in Settings.', 400);
    const { provider, id } = model;
    const { name } = profiles[provider];
    const messages = input.messages;
    if (!Array.isArray(messages) || !messages.length || messages.length > 24 ||
        messages.some(message => !message || !['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string') ||
        messages.reduce((sum, message) => sum + message.content.length, 0) > 160000) {
      return localError('This task is too large or invalid. Shorten it and retry.', 400);
    }
    const body = {
      model: id,
      messages: messages.map(({ role, content }) => ({ role, content })),
      stream: isStream,
      max_tokens: Math.min(8000, Math.max(256, Math.floor(Number(input.maxTokens) || 2048))),
      temperature: Number.isFinite(input.temperature) ? Math.max(0, Math.min(1.5, input.temperature)) : 0.7,
    };
    try {
      const result = await call(provider, '/chat/completions', { key: input.key, body, signal, timeout: 174000 });
      if (!result.ok) {
        await result.body?.cancel();
        return localError(connectionMessage(name, result.status), result.status >= 500 ? 502 : result.status);
      }
      if (isStream) {
        if (!result.body || !result.headers.get('content-type')?.includes('text/event-stream')) {
          await result.body?.cancel();
          return localError(`${name} did not return a text event stream. Check its server and model.`);
        }
        return new Response(boundedBody(result.body, STREAM_LIMIT), { headers: { 'Content-Type':'text/event-stream; charset=utf-8' } });
      }
      const payload = await readResponse(result);
      const choice = payload?.choices?.[0];
      const content = choice?.message?.content;
      const text = typeof content === 'string' ? content : Array.isArray(content)
        ? content.flatMap(part => typeof part?.text === 'string' ? [part.text] : []).join('\n') : '';
      if (!text.trim()) return localError(`${name} returned no text. Check the model supports text chat or increase the output limit.`);
      return Response.json({ text, model: input.model, usage: payload.usage ?? null, finishReason: choice.finish_reason, demo: false });
    } catch (failure) {
      if (failure?.name === 'TimeoutError') return localError(`${name} timed out. Try a smaller or already loaded model.`, 504);
      return localError(`Could not complete the local request. Check that ${name} is running and try again.`);
    }
  };
}
