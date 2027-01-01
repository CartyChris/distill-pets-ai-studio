export const STUDIO_VIEWS = Object.freeze([
  ['workspace', 'Workspace', 'new task write prompt'],
  ['transfer', 'Transfer Lab', 'AI teach student chatgpt codex openai transfer zip local target bridge skill'],
  ['chat', 'Conversations', 'chat threads messages history'],
  ['memory', 'Memory banks', 'grove attachments knowledge research datasets python local kits lora gguf diffusion weight space dpo'],
  ['garden', 'Dataset Garden', 'create datasets imports chatgpt csv pair flip lab counterfactual latent synthetic data teacher nemo mlx safetensors gguf benchmark coach prompt lora qlora dora'],
  ['academy', 'Distillation Trail', 'tutorial learn beginner guide'],
  ['powers', 'Superpowers', 'workflow automation recipes'],
  ['forge', 'Forge studio', 'mermaid diagram generative ui'],
  ['teaching', 'Teaching workshop', 'student teacher practice feedback revision dataset training'],
  ['wilds', 'Wilds', 'expedition outing mission field guide discoveries landmarks biome'],
  ['adventure', 'Open World', 'wilds map play passport postcard adventure'],
  ['code', 'Code studio', 'editor files project preview build'],
  ['live', 'Live room', 'observer stream running activity'],
  ['research', 'Research', 'sources evidence citations'],
  ['lessons', 'Model chips', 'lessons distill equip library'],
  ['lab', 'Chip lab', 'experiment evaluate rubric blind preferences'],
  ['compare', 'Compare', 'baseline a/b results'],
  ['pets', 'Pets', 'animals garden play care'],
  ['customize', 'Customize', 'themes colors outfits wardrobe appearance'],
  ['settings', 'Settings', 'openrouter key setup models backup install'],
]);

// How the screens are grouped in the sidebar and the view picker.
export const VIEW_GROUPS = Object.freeze([
  ['Work', ['workspace', 'chat', 'research', 'live']],
  ['Teach', ['academy', 'teaching', 'transfer', 'lessons', 'powers']],
  ['Data and tests', ['garden', 'memory', 'lab', 'compare']],
  ['Play', ['wilds', 'adventure', 'pets', 'customize']],
  ['Build', ['code', 'forge']],
  ['Studio', ['settings']],
]);
export const VIEW_HINTS = Object.freeze({
  workspace: 'Give a companion a task', transfer: 'Teach a skill to another model', chat: 'Continue a good idea',
  memory: 'Notes your team can use', garden: 'Build and check datasets', academy: 'Learn in five steps',
  powers: 'Reusable workflows', forge: 'Diagrams and small interfaces', teaching: 'Try, get feedback, revise',
  wilds: 'Send the team on an outing', adventure: 'Walk the whole map', code: 'Edit files and preview',
  live: 'Watch work arrive', research: 'Answers with sources', lessons: 'Your saved model chips',
  lab: 'Blind A/B experiments', compare: 'With and without a chip', pets: 'Treats and play',
  customize: 'Colors and outfits', settings: 'Keys, models and backups',
});
// A narrow dock needs a shorter word for a few screens.
export const DOCK_LABELS = Object.freeze({ chat: 'Chats', garden: 'Dataset', academy: 'Trail', teaching: 'Workshop' });
const VIEW_IDS = STUDIO_VIEWS.map(([id]) => id);
export const isView = id => VIEW_IDS.includes(id);
export const DOCK_LIMIT = 4;
export const DEFAULT_DOCK = Object.freeze(['workspace', 'garden', 'adventure', 'chat']);
export function cleanDock(value) {
  if (!Array.isArray(value)) return [...DEFAULT_DOCK];
  return [...new Set(value.filter(isView))].slice(0, DOCK_LIMIT);
}
export const dockOrder = dock => [...dock, ...VIEW_IDS.filter(id => !dock.includes(id))];

export function findStudioViews(query) {
  const terms = String(query ?? '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  return STUDIO_VIEWS.filter(([id, label, keywords]) => {
    const searchable = `${id} ${label.toLowerCase()} ${keywords}`;
    return terms.every(term => searchable.includes(term));
  }).map(([id]) => id);
}

export function connectViewDirectory(dialog) {
  const picker = dialog.querySelector('.view-picker');
  const input = picker.querySelector('input');
  const status = picker.querySelector('[role="status"]');
  const cards = Array.from(picker.querySelectorAll('[data-page]'));
  const update = () => {
    const visible = new Set(findStudioViews(input.value));
    for (const card of cards) {
      card.hidden = !visible.has(card.dataset.page);
      const holder = card.closest('.view-card');
      if (holder) holder.hidden = card.hidden;
    }
    for (const group of picker.querySelectorAll('.view-group')) group.hidden = !group.querySelector('[data-page]:not([hidden])');
    status.textContent = visible.size ? '' : 'No matching views. Try “models”, “play”, or “training”.';
  };
  input.addEventListener('input', update);
  picker.addEventListener('keydown', event => {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    const visible = cards.filter(card => !card.hidden);
    if (event.key === 'Enter' && event.target === input && visible.length && input.value.trim()) {
      event.preventDefault();
      visible[0].click();
      return;
    }
    if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return;
    const index = visible.indexOf(event.target);
    if (!visible.length || (event.target !== input && index < 0)) return;
    event.preventDefault();
    if (event.key === 'ArrowDown') visible[Math.min(index + 1, visible.length - 1)].focus();
    else if (index > 0) visible[index - 1].focus();
    else input.focus();
  });
  input.focus({ preventScroll: true });
}
