const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('siftWindow', {
    isElectron: true,
    setTheme: (theme) => ipcRenderer.send('sift:set-theme', theme === 'light' ? 'light' : 'dark')
});
