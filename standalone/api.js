import { sample } from '../backend/playground.ts';
import { APIError } from '../src/api.js';
import bundledCatalog from '../src/catalog.json';

const endpoint = 'https://openrouter.ai/api/v1/chat/completions';
const modelCatalog = 'https://openrouter.ai/api/v1/models';
const messages = {
  401: 'OpenRouter rejected this key. Check it in Settings.',
  402: 'Your OpenRouter account needs credits for this model.',
  403: 'This model is unavailable to your OpenRouter account.',
  404: 'This model ID is unavailable. Choose another model.',
  429: 'OpenRouter is rate limiting requests. Wait a moment, then retry.',
};

function reject(message, status = 0) {
  throw new APIError(message, status, { error: message });
}

async function refreshCatalog() {
  try {
    const response = await fetch(modelCatalog, {
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) throw Error('OpenRouter catalog request failed.');
    const data = await response.json();
    if (!Array.isArray(data?.data)) throw Error('OpenRouter catalog is missing model entries.');
    const models = data.data.filter(model => typeof model?.id === 'string' && typeof model.name === 'string' &&
      (!Array.isArray(model.architecture?.output_modalities) || model.architecture.output_modalities.includes('text'))).map(model => ({
      id: model.id,
      name: model.name,
      context: model.context_length,
      pricing: model.pricing,
      supported: Array.isArray(model.supported_parameters) ? model.supported_parameters : [],
    }));
    return { data: { source: 'live', models } };
  } catch {
    reject('Could not refresh the OpenRouter catalog. The bundled model list and manual model entry are still available.', 502);
  }
}

export const api = {
  async get(path, { refresh = false } = {}) {
    if (path !== '/api/models') reject('This route is unavailable in the single-file edition.', 404);
    if (refresh) return refreshCatalog();
    // Default startup and model selection require no network access.
    return { data: { source: 'bundled', updated: bundledCatalog.updated, models: bundledCatalog.models.slice() } };
  },

  async post(path, input, options = {}) {
    if (path !== '/api/complete') reject('This route is unavailable in the single-file edition.', 404);
    if (!Array.isArray(input?.messages) || !input.messages.length || input.messages.length > 24 ||
        input.messages.some(message => !['system', 'user', 'assistant'].includes(message?.role) || typeof message.content !== 'string') ||
        input.messages.reduce((total, message) => total + message.content.length, 0) > 160000) {
      reject('This task is too large or malformed. Check the task and try again.', 400);
    }
    if (input.demo === true) {
      return { data: { text: sample(input), model: 'playground/sample', usage: null, demo: true } };
    }
    if (typeof input.model !== 'string' || !/^[a-zA-Z0-9._:/@+-]{1,200}$/.test(input.model)) {
      reject('Choose an OpenRouter text model in Settings first.', 400);
    }
    if (typeof input.key !== 'string' || !/^\S{15,512}$/.test(input.key)) {
      reject('Add a valid OpenRouter key in Settings.', 401);
    }

    const controller = new AbortController();
    const cancel = () => controller.abort();
    if (options.signal?.aborted) cancel();
    else options.signal?.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(cancel, 55000);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: 'Bearer ' + input.key,
          'Content-Type': 'application/json',
          'X-Title': 'Distill Pets AI Studio',
        },
        body: JSON.stringify({
          model: input.model,
          messages: input.messages,
          temperature: Number.isFinite(input.temperature) ? Math.max(0, Math.min(1.5, input.temperature)) : 0.7,
          max_tokens: Math.min(8000, Math.max(256, Math.floor(Number(input.maxTokens) || 2048))),
        }),
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
      });
      if (!response.ok) reject(messages[response.status] || 'OpenRouter could not finish this request. Try again or choose another model.', response.status);
      const data = await response.json();
      const choice = data?.choices?.[0];
      const content = choice?.message?.content;
      const output = typeof content === 'string' ? content :
        Array.isArray(content) ? content.flatMap(part => typeof part?.text === 'string' ? [part.text] : []).join('\n') : '';
      if (data?.error || !output.trim()) reject('OpenRouter returned no usable text. Try another model or revise the task.', 502);
      return { data: {
        text: output,
        model: typeof data.model === 'string' ? data.model : input.model,
        usage: data.usage || null,
        finishReason: choice?.finish_reason,
        demo: false,
      } };
    } catch (error) {
      if (error instanceof APIError) throw error;
      if (controller.signal.aborted) reject('The request was stopped or timed out.');
      reject('Could not reach OpenRouter. Check your connection and browser permissions for local files, or use the Playground.');
    } finally {
      clearTimeout(timer);
      options.signal?.removeEventListener('abort', cancel);
    }
  },
};
