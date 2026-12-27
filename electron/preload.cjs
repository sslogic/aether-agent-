const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('aetherElectron', {
  isElectron: true,
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openChromeApp: (url, guideData) => ipcRenderer.invoke('open-chrome-app', url, guideData),
  pickModelFile: () => ipcRenderer.invoke('pick-model-file'),
  pickDavFile: () => ipcRenderer.invoke('pick-dav-file'),
  saveDavFile: () => ipcRenderer.invoke('save-dav-file'),
});
