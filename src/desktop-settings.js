import { api } from './api.js';
import { LOCAL_PROVIDERS, parseLocalModel } from './local-model-id.js';

export function createDesktopSettings(bridge, { escape, button, isBusy, onModels, applyWorkspace, toast }) {
  let localKey = '';
  let status = { state:'local', message:'Saved on this Mac.' };
  let providers = [];
  let catalogRevision = 0;
  let queuedWorkspace = null;
  let refreshing = false;

  function displayStatus() {
    const card = document.getElementById('desktop-sync-card');
    if (!card) return;
    card.querySelector('[data-desktop-status]').textContent = status.message;
    card.querySelector('[data-desktop-folder]').textContent = status.folder || '';
    card.querySelector('[data-desktop-conflict]').hidden = !status.hasConflict;
    card.querySelector('[data-action="desktop-sync-disconnect"]').hidden = !status.folder;
  }

  function showProviders() {
    const node = document.getElementById('desktop-providers');
    if (node) node.textContent = providers.map(({ provider, message }) => `${LOCAL_PROVIDERS[provider].name} — ${message}`).join(' · ');
  }

  async function refreshModels() {
    const revision = ++catalogRevision;
    if (!refreshing) {
      refreshing = true;
      const node = document.getElementById('desktop-providers');
      if (node) node.textContent = 'Checking local model servers…';
    }
    try {
      const { data } = await api.post('/api/desktop/models', { unslothKey: localKey });
      if (revision !== catalogRevision) return;
      providers = Array.isArray(data?.providers) ? data.providers.filter(item => item && Object.hasOwn(LOCAL_PROVIDERS, item.provider) && typeof item.message === 'string') : [];
      const models = Array.isArray(data?.models) ? data.models.filter(item => item && parseLocalModel(item.id) && typeof item.name === 'string') : [];
      onModels(models);
    } catch {
      if (revision !== catalogRevision) return;
      providers = Object.keys(LOCAL_PROVIDERS).map(provider => ({ provider, message:'Could not check this server. Refresh to retry.' }));
    } finally {
      if (revision === catalogRevision) { refreshing = false; showProviders(); }
    }
  }

  function applyQueued() {
    if (!queuedWorkspace || isBusy()) return;
    const { serialized, accept } = queuedWorkspace;
    queuedWorkspace = null;
    try { applyWorkspace(serialized); accept?.(); }
    catch { toast('A synced workspace was invalid. Your current work was kept.'); }
  }

  async function syncStatus(operation = () => bridge.syncStatus()) {
    try { status = await operation(); }
    catch { status = { ...status, state:'error', message:'Workspace sync could not complete. Check the chosen folder.' }; }
    displayStatus();
  }

  function start() {
    bridge.onWorkspaceUpdate((serialized, accept) => {
      queuedWorkspace = { serialized, accept };
      applyQueued();
      void syncStatus();
    });
    void syncStatus();
    void refreshModels();
    setInterval(() => {
      applyQueued();
      if (document.visibilityState === 'visible' && document.getElementById('desktop-sync-card')) void syncStatus();
    }, 2400);
    setInterval(() => {
      if (document.visibilityState === 'visible' && document.getElementById('desktop-sync-card') && !refreshing) void refreshModels();
    }, 30000);
  }

  function save(serialized) {
    bridge.saveWorkspace(serialized).then(next => {
      if (next?.state === 'error' && status.state !== 'error') toast(next.message);
      if (next) status = next;
      displayStatus();
    }, () => toast('Could not save the desktop workspace. Export a backup before closing.'));
  }

  function view() {
    return `<section class="card" aria-labelledby="desktop-model-title">
      <div class="row between"><h2 id="desktop-model-title">Local models</h2>${button('desktop-models-refresh', 'Refresh local models')}</div>
      <p class="help">Start Ollama or Unsloth Studio on this computer. Detected models appear under Pick your brains. Each companion can use a different engine.</p>
      <p id="desktop-providers" class="help" aria-live="polite">${escape(providers.map(({provider, message}) => `${LOCAL_PROVIDERS[provider].name} — ${message}`).join(' · ') || 'Checking local model servers…')}</p>
      <label class="label" for="desktop-unsloth-key">Unsloth Studio API key</label>
      <input id="desktop-unsloth-key" type="password" autocomplete="off" spellcheck="false" maxlength="512" value="${escape(localKey)}">
      <p class="help">Enter a key if your Unsloth Studio server requires it. It stays in memory and is sent only to that localhost server. Ollama needs no key.</p>
    </section><section class="card" id="desktop-sync-card" aria-labelledby="desktop-sync-title">
      <h2 id="desktop-sync-title">Workspace sync</h2>
      <p class="help">Choose a private folder, such as one in iCloud Drive, on each Mac you use. The app syncs workspace changes through that folder. API keys and model weights stay on each device.</p>
      <p data-desktop-status aria-live="polite">${escape(status.message)}</p><p class="help" data-desktop-folder>${escape(status.folder || '')}</p>
      <div class="row">${button('desktop-sync-choose', 'Choose sync folder', 'blue')}${button('desktop-sync-disconnect', 'Disconnect folder', '', status.folder ? '' : 'hidden')}</div>
      <div data-desktop-conflict ${status.hasConflict ? '' : 'hidden'}>
        <p>Your Mac and another copy both changed. Pick the workspace to continue. The other copy is backed up.</p>
        <div class="row">${button('desktop-sync-use-local', 'Keep this Mac’s copy')}${button('desktop-sync-use-incoming', 'Use incoming copy')}</div>
      </div>
    </section>`;
  }

  async function action(name) {
    if (name === 'desktop-models-refresh') return refreshModels();
    if (isBusy()) return toast('Finish or stop the current task before changing workspace sync.');
    if (name === 'desktop-sync-choose') return syncStatus(() => bridge.chooseSyncFolder());
    if (name === 'desktop-sync-disconnect') return syncStatus(() => bridge.disconnectSync());
    if (name === 'desktop-sync-use-local') return syncStatus(() => bridge.resolveSync('local'));
    if (name === 'desktop-sync-use-incoming') return syncStatus(() => bridge.resolveSync('incoming'));
  }

  return { start, save, view, action, refreshModels, setKey: value => { localKey = value.trim().slice(0, 512); }, getKey: () => localKey };
}
