const {contextBridge, ipcRenderer} = require('electron');

const listen = channel => fn => {
  const listener = () => fn();
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('daru', {
  modelStatus: () => ipcRenderer.invoke('model:status'),
  connectModel: () => ipcRenderer.invoke('model:connect'),
  disconnectModel: forget => ipcRenderer.invoke('model:disconnect', forget),
  listModels: () => ipcRenderer.invoke('model:list'),
  askModel: (history, id) => ipcRenderer.invoke('model:ask', history, id),
  getShortcut: () => ipcRenderer.invoke('shortcut:get'),
  setShortcut: value => ipcRenderer.invoke('shortcut:set', value),
  onQuickOpen: listen('quick:open'),
  onRecordsChanged: listen('records:changed'),
  read: () => ipcRenderer.invoke('records:read'),
  write: items => ipcRenderer.invoke('records:write', items),
  location: () => ipcRenderer.invoke('records:location'),
  updates: () => ipcRenderer.invoke('updates:status'),
  checkUpdates: () => ipcRenderer.invoke('updates:check'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  mcpInfo: () => ipcRenderer.invoke('mcp:info'),
});
