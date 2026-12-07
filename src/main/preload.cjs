const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  init: () => ipcRenderer.invoke('app:init'),
  selectDirectory: () => ipcRenderer.invoke('directory:select'),
  inspectDirectory: dirPath => ipcRenderer.invoke('directory:inspect', dirPath),
  installTools: directory => ipcRenderer.invoke('installer:install', directory),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  updateSettings: patch => ipcRenderer.invoke('settings:update', patch),
  openLogsFolder: () => ipcRenderer.invoke('logs:open'),
  openMoonloaderFolder: directory => ipcRenderer.invoke('directory:open', directory),
  minimizeWindow: () => ipcRenderer.send('window:minimize'),
  closeWindow: () => ipcRenderer.send('window:close'),
  onInstallProgress: callback => {
    if (typeof callback !== 'function') {
      return () => {};
    }
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('install-progress', listener);
    return () => ipcRenderer.removeListener('install-progress', listener);
  }
});
