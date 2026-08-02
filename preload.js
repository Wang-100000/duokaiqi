const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  getAccounts: () => ipcRenderer.invoke('get-accounts'),
  saveAccounts: (accounts) => ipcRenderer.invoke('save-accounts', accounts),
  clearSession: (partition) => ipcRenderer.invoke('clear-session', partition),
  getUserDataPath: () => ipcRenderer.invoke('get-user-data-path'),
  getExtensions: () => ipcRenderer.invoke('get-extensions'),
  ensureExtensions: (partition) => ipcRenderer.invoke('ensure-extensions', partition),
  addExtension: (partitions) => ipcRenderer.invoke('add-extension', partitions),
  removeExtension: (extPath, partitions) => ipcRenderer.invoke('remove-extension', extPath, partitions),
  reloadExtension: (extPath, partitions) => ipcRenderer.invoke('reload-extension', extPath, partitions),
  searchExtensions: (query) => ipcRenderer.invoke('search-extensions', query),
  installStoreExtension: (item, partitions) => ipcRenderer.invoke('install-store-extension', item, partitions),
  prefetchExtension: (item) => ipcRenderer.invoke('prefetch-extension', item),
  pickCrxFile: () => ipcRenderer.invoke('pick-crx-file'),
  installCrxFile: (crxPath, partitions) => ipcRenderer.invoke('install-crx-file', crxPath, partitions),
  openExtensionPage: (extPath, partition) => ipcRenderer.invoke('open-extension-page', extPath, partition),
  openExtensionPopup: (extPath, partition) => ipcRenderer.invoke('open-extension-popup', extPath, partition),
  setExtensionState: (extPath, changes, partitions) => ipcRenderer.invoke('set-extension-state', extPath, changes, partitions),
  openInBrowser: (url, partition) => ipcRenderer.invoke('open-in-browser', url, partition),
  onOpenUrlAsTab: (callback) => {
    ipcRenderer.on('open-url-as-tab', (event, url) => callback(url));
  },
});
