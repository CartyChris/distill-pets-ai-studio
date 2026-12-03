import { app, BrowserWindow, dialog, ipcMain, Menu, session, shell } from 'electron';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../portable/server.mjs';
import { createLocalModelGateway } from './local-models.mjs';
import { openWorkspaceSync } from './workspace-sync.mjs';

const name = 'Distill Pets AI Studio';
const appRoot = fileURLToPath(new URL('../', import.meta.url));
const desktopToken = randomBytes(32).toString('base64url');
app.setName(name);
const hasLock = app.requestSingleInstanceLock();
if (!hasLock) app.quit();

let window;
let server;
let store;
let origin;
let polling;
let quitting = false;

function mainFrame(frame) {
  if (!frame || !window || window.isDestroyed()) return false;
  const owner = window.webContents.mainFrame;
  return owner && owner.processId === frame.processId && owner.routingId === frame.routingId &&
    frame.url.startsWith(`${origin}/`);
}

function registerWorkspaceBridge() {
  ipcMain.on('distill:workspace:bootstrap', event => {
    event.returnValue = mainFrame(event.senderFrame) ? store.bootstrap() : null;
  });
  const handle = (action, callback) => {
    ipcMain.handle(`distill:workspace:${action}`, (event, ...args) => {
      if (!mainFrame(event.senderFrame)) throw new Error('Workspace access is limited to the main app window.');
      return callback(...args);
    });
  };

  handle('save', (workspace, revision) => {
    if (typeof workspace !== 'string' || (revision !== null && !/^[a-f0-9]{64}$/.test(revision))) {
      throw new Error('Invalid workspace save.');
    }
    return store.save(workspace, revision);
  });
  handle('status', () => store.status());
  handle('choose', async () => {
    const choice = await dialog.showOpenDialog(window, {
      title: 'Choose a workspace sync folder',
      buttonLabel: 'Use this folder',
      message: 'Select the same folder on each Mac. For cross-Mac sync, choose a folder shared by iCloud Drive, Dropbox, or your file-sync service.',
      properties: ['openDirectory', 'createDirectory'],
    });
    return choice.canceled ? store.status() : store.connect(choice.filePaths[0]);
  });
  handle('disconnect', () => store.disconnect());
  handle('resolve', choice => store.resolve(choice));
}

function showExternal(target) {
  try {
    const url = new URL(target);
    if (url.origin !== origin && ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password) {
      void shell.openExternal(url.href).catch(() => {});
    }
  } catch {}
}

async function openWindow(desktopSession) {
  if (window && !window.isDestroyed()) {
    if (window.isMinimized()) window.restore();
    window.focus();
    return;
  }
  window = new BrowserWindow({
    title: name,
    width: 1340,
    height: 900,
    minWidth: 650,
    minHeight: 520,
    backgroundColor: '#f5f3ee',
    show: false,
    webPreferences: {
      session: desktopSession,
      preload: path.join(appRoot, 'desktop/preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webviewTag: false,
    },
  });
  window.once('ready-to-show', () => window?.show());
  window.on('closed', () => { window = null; });
  const contents = window.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    showExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, target) => {
    if (target !== `${origin}/`) {
      event.preventDefault();
      showExternal(target);
    }
  });
  contents.on('will-attach-webview', event => event.preventDefault());
  await window.loadURL(`${origin}/`);
}

async function start() {
  store = await openWorkspaceSync(path.join(app.getPath('userData'), 'Distill Pets Workspace'), ({ workspace, revision }) => {
    if (window && !window.isDestroyed()) window.webContents.send('distill:workspace:incoming', { workspace, revision });
  });
  await store.tick();
  server = await startServer({
    host: '127.0.0.1',
    port: 0,
    root: appRoot,
    publicOrigin: '',
    desktopToken,
    desktopApi: createLocalModelGateway({
      ports: { ollama: process.env.DISTILL_PETS_OLLAMA_PORT, unsloth: process.env.DISTILL_PETS_UNSLOTH_PORT },
    }),
  });
  origin = `http://127.0.0.1:${server.address().port}`;
  const desktopSession = session.fromPartition('distill-pets-desktop');
  desktopSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  desktopSession.setPermissionCheckHandler(() => false);
  desktopSession.webRequest.onBeforeSendHeaders({ urls: [`${origin}/api/*`] }, (details, callback) => {
    const requestHeaders = details.requestHeaders;
    if (mainFrame(details.frame)) requestHeaders['X-Distill-Desktop'] = desktopToken;
    callback({ requestHeaders });
  });

  const open = () => openWindow(desktopSession).catch(handleFailure);
  app.on('activate', () => { void open(); });
  app.on('second-instance', () => { void open(); });
  registerWorkspaceBridge();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { role: 'editMenu' },
    { role: 'viewMenu' },
    { role: 'windowMenu' },
  ]));
  let syncInProgress = false;
  polling = setInterval(async () => {
    if (syncInProgress || quitting || !store.status().folder) return;
    syncInProgress = true;
    try { await store.tick(); } finally { syncInProgress = false; }
  }, 4000);
  await openWindow(desktopSession);
}

function handleFailure() {
  dialog.showErrorBox(name, 'Distill Pets could not open its local workspace. Restart the app and check that its Application Support folder is readable.');
  app.quit();
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
app.on('before-quit', event => {
  if (quitting) return;
  quitting = true;
  clearInterval(polling);
  event.preventDefault();
  Promise.resolve(store?.idle()).finally(() => {
    server?.close();
    server?.closeAllConnections();
    app.quit();
  });
});
if (hasLock) app.whenReady().then(start).catch(handleFailure);
