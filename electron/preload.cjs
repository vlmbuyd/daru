const {contextBridge, ipcRenderer} = require('electron');

const listen = channel => fn => {
  const listener = (_event, ...args) => fn(...args);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
};

contextBridge.exposeInMainWorld('daru', {
  modelStatus: () => ipcRenderer.invoke('model:status'),
  connectModel: () => ipcRenderer.invoke('model:connect'),
  disconnectModel: forget => ipcRenderer.invoke('model:disconnect', forget),
  listModels: () => ipcRenderer.invoke('model:list'),
  claudeStatus: refresh => ipcRenderer.invoke('claude:status', refresh),
  askAgent: (provider, history, id) => ipcRenderer.invoke('agent:ask', provider, history, id),
  getShortcut: name => ipcRenderer.invoke('shortcut:get', name),
  setShortcut: (name, value) => ipcRenderer.invoke('shortcut:set', name, value),
  getReminders: () => ipcRenderer.invoke('reminders:get'),
  setReminders: value => ipcRenderer.invoke('reminders:set', value),
  onChatOpen: listen('chat:open'),
  onChatFocus: listen('chat:focus'),
  onTodayFocus: listen('today:focus'),
  onItemOpen: listen('item:open'),
  openMain: id => ipcRenderer.invoke('window:open-main', id),
  openChat: () => ipcRenderer.invoke('window:open-chat'),
  hideWindow: () => ipcRenderer.invoke('window:hide'),
  onRecordsChanged: listen('records:changed'),
  getProfile: () => ipcRenderer.invoke('profile:get'),
  setProfile: value => ipcRenderer.invoke('profile:set', value),
  onProfileChanged: listen('profile:changed'),
  onRoutineFired: listen('routine:fired'),
  pendingRoutines: () => ipcRenderer.invoke('routine:pending'),
  read: () => ipcRenderer.invoke('records:read'),
  write: items => ipcRenderer.invoke('records:write', items),
  location: () => ipcRenderer.invoke('records:location'),
  updates: () => ipcRenderer.invoke('updates:status'),
  checkUpdates: () => ipcRenderer.invoke('updates:check'),
  installUpdate: () => ipcRenderer.invoke('updates:install'),
  mcpInfo: () => ipcRenderer.invoke('mcp:info'),
  onUpdateStatus: listen('updates:changed'),
  dictationStatus: () => ipcRenderer.invoke('dictation:status'),
  startDictation: options => ipcRenderer.invoke('dictation:start', options),
  stopDictation: () => ipcRenderer.invoke('dictation:stop'),
  cancelDictation: () => ipcRenderer.invoke('dictation:cancel'),
  onDictation: listen('dictation:event'),
  openSettings: tab => ipcRenderer.invoke('window:open-settings', tab),
  onSettingsOpen: listen('settings:open'),
});
