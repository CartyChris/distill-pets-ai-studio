import { parseLocalModel } from './local-model-id.js';

const endpoints = Object.freeze({
  openai: 'https://api.openai.com/v1/responses',
  openrouter: 'https://openrouter.ai/api/v1/chat/completions',
  local: '/api/desktop/complete',
});
const names = { openai: 'OpenAI', openrouter: 'OpenRouter', local: 'Local model' };
const openAIModels = 'https://api.openai.com/v1/models';

async function fetchJSON(url, options, name) {
  const response = await fetch(url, {
    ...options,
    credentials: url === endpoints.local ? 'same-origin' : 'omit',
    redirect: 'error',
    cache: 'no-store',
  });
  if (!response.ok) {
    const details = {
      400: 'Check that the selected model supports text generation at this endpoint.',
      401: 'Check the API key for this provider.',
      403: 'Check the API key permissions and model access.',
      404: 'Check the model ID and access.',
      429: 'Check the API rate limit and available credits.',
    };
    throw new Error(
      `${name} returned HTTP ${response.status}. ${details[response.status] ?? 'Try again later.'}`,
    );
  }
  const payload = await response.json();
  if (!payload || typeof payload !== 'object' || payload.error) {
    throw new Error(`${name} returned an error.`);
  }
  return payload;
}

function authorization(key, name) {
  if (typeof key !== 'string' || !/^[!-~]+$/.test(key.trim())) {
    const location = name === names.openrouter ? 'Transfer Lab or Settings' : 'Transfer Lab';
    throw new Error(`Enter a valid ${name} API key in ${location}.`);
  }
  return { Authorization: `Bearer ${key.trim()}` };
}

export async function listOpenAI(key, signal) {
  const payload = await fetchJSON(
    openAIModels,
    {
      headers: authorization(key, names.openai),
      signal,
    },
    names.openai,
  );
  if (!Array.isArray(payload.data)) throw new Error('OpenAI returned an invalid model list.');
  return [
    ...new Set(payload.data.flatMap((row) => (typeof row?.id === 'string' && row.id ? [row.id] : []))),
  ].sort((a, b) => a.localeCompare(b));
}

export function providerRequest(provider, model, prompt) {
  if (!Object.hasOwn(endpoints, provider)) throw new Error('Choose a supported model provider.');
  if (typeof model !== 'string' || !model.trim()) throw new Error('Enter or select a model ID.');
  if (typeof prompt !== 'string' || !prompt.trim()) throw new Error('Enter a prompt.');
  model = model.trim();
  const local = provider === 'local' ? parseLocalModel(model) : null;
  if (provider === 'local' && !local) throw new Error('Choose an Ollama or Unsloth Studio model.');
  const messages = [{ role: 'user', content: prompt }];
  const body = {
    openai: { model, input: prompt, store: false, max_output_tokens: 8000 },
    openrouter: { model, messages, max_tokens: 8000 },
    local: { model, messages, maxTokens: 8000 },
  }[provider];
  return { provider, model, destination: endpoints[provider], body, localProvider: local?.provider };
}

function responseText(provider, payload) {
  if (provider === 'openai') {
    if (payload.status !== 'completed' || payload.incomplete_details) {
      throw new Error('OpenAI did not complete the response.');
    }
    const parts = (Array.isArray(payload.output) ? payload.output : [])
      .filter((item) => item?.type === 'message' && item.role === 'assistant')
      .flatMap((item) => (Array.isArray(item.content) ? item.content : []));
    if (parts.some((part) => part?.type === 'refusal')) throw new Error('OpenAI declined the request.');
    return parts
      .flatMap((part) => (part?.type === 'output_text' && typeof part.text === 'string' ? [part.text] : []))
      .join('\n');
  }
  const choice = payload.choices?.[0];
  const finishReason = provider === 'local' ? payload.finishReason : choice?.finish_reason;
  if ((finishReason != null && finishReason !== 'stop') || choice?.message?.refusal || choice?.error) {
    throw new Error(`${names[provider]} did not complete the text response.`);
  }
  return provider === 'local' ? payload.text : choice?.message?.content;
}

export async function callProvider(request, key, signal) {
  const { provider, destination, body } = request;
  if (!Object.hasOwn(endpoints, provider) || destination !== endpoints[provider]) {
    throw new Error('Invalid model provider destination.');
  }
  const name = names[provider];
  const headers = { 'Content-Type': 'application/json' };
  let wireBody = body;
  if (provider === 'local') {
    const local = parseLocalModel(body?.model);
    if (!local) throw new Error('Choose an Ollama or Unsloth Studio model.');
    wireBody = { model: body.model, messages: body.messages, maxTokens: body.maxTokens };
    if (local.provider === 'unsloth' && key) wireBody.key = key;
  } else {
    Object.assign(headers, authorization(key, name));
  }
  const payload = await fetchJSON(
    destination,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(wireBody),
      signal,
    },
    name,
  );
  const result = responseText(provider, payload);
  if (typeof result !== 'string' || !result.trim()) throw new Error(`${name} returned no text.`);
  return result;
}
