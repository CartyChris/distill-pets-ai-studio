const { contextBridge, ipcRenderer } = require('electron');

const initial = ipcRenderer.sendSync('distill:workspace:bootstrap');
if (initial) {
  let generation = { revision: initial.revision };
  let saves = Promise.resolve();

  contextBridge.exposeInMainWorld('distillDesktop', {
    readWorkspace: () => initial.workspace,
    saveWorkspace: workspace => {
      // Saves from the old renderer state can still be queued when an incoming
      // snapshot is accepted. Keep their original revision chain so the main
      // process can retain both copies instead of treating one as an overwrite.
      const source = generation;
      const result = saves.then(async () => {
        const saved = await ipcRenderer.invoke('distill:workspace:save', workspace, source.revision);
        if (saved.saved) source.revision = saved.revision;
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
        callback(incoming.workspace, () => { generation = { revision: incoming.revision }; });
      };
      ipcRenderer.on('distill:workspace:incoming', receive);
      return () => ipcRenderer.removeListener('distill:workspace:incoming', receive);
    },
  });
}
