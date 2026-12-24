const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('tray', {
  choose: (id) => ipcRenderer.send('menu', id),
  listen: (callback) => ipcRenderer.on('menu', (_, at) => callback(at)),
})
