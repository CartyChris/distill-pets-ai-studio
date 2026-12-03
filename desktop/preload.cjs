const { contextBridge, ipcRenderer } = require('electron');

const initial = ipcRenderer.sendSync('distill:workspace:bootstrap');
if (initial) {
  let revision = initial.revision;
  let accepted = 0;
  let saves = Promise.resolve();

  contextBridge.exposeInMainWorld('distillDesktop', {
    readWorkspace: () => initial.workspace,
    saveWorkspace: workspace => {
      const result = saves.then(async () => {
        const lastAccepted = accepted;
        const saved = await ipcRenderer.invoke('distill:workspace:save', workspace, revision);
        if (saved.saved && lastAccepted === accepted) revision = saved.revision;
        return saved;
      });
      saves = result.catch(() => {});
      return result;
    },
    syncStatus: () => ipcRenderer.invoke('distill:workspace:status'),
    chooseSyncFolder: () => ipcRenderer.invoke('distill:workspace:choose'),
    disconnectSync: () => ipcRenderer.invoke('distill:workspace:disconnect'),
    resolveSync: choice => ipcRenderer.invoke('distill:workspace:resolve', choice),
    onWorkspaceUpdate: callback => {
      const receive = (_event, incoming) => {
        callback(incoming.workspace, () => { revision = incoming.revision; accepted++; });
      };
      ipcRenderer.on('distill:workspace:incoming', receive);
      return () => ipcRenderer.removeListener('distill:workspace:incoming', receive);
    },
  });
}
