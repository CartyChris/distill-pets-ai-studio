export const LOCAL_PROVIDERS = Object.freeze({
  ollama: { name: 'Ollama', port: 11434 },
  unsloth: { name: 'Unsloth Studio', port: 8888 },
});

export function parseLocalModel(value) {
  if (typeof value !== 'string' || value.length > 200) return null;
  const prefix = /^(ollama|unsloth):/.exec(value);
  if (!prefix) return null;
  const id = value.slice(prefix[0].length);
  // IDs can contain repo names, tags and GGUF filenames. They are JSON data,
  // never paths, and have no effect on the destination URL.
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/@+-]*$/.test(id) || id.includes('://') || id.split('/').includes('..')) return null;
  return { provider: prefix[1], id };
}
