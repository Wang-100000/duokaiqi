const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getAccounts: () => ipcRenderer.invoke('get-accounts'),
  saveAccounts: (accounts) => ipcRenderer.invoke('save-accounts', accounts),
  clearSession: (partition) => ipcRenderer.invoke('clear-session', partition),
  getUserDataPath: () => ipcRenderer.invoke('get-user-data-path'),
});
