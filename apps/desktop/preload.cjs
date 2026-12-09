const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('askRedstein', (question, requestId) => ipcRenderer.invoke('ask-redstein', question, requestId))
contextBridge.exposeInMainWorld('stopRedstein', requestId => ipcRenderer.invoke('stop-redstein', requestId))
contextBridge.exposeInMainWorld('onRedsteinDelta', callback => {
  const listener = (_event, requestId, delta) => callback(requestId, delta)
  ipcRenderer.on('redstein-delta', listener)
  return () => ipcRenderer.removeListener('redstein-delta', listener)
})

contextBridge.exposeInMainWorld('openAISettings', {
  status: () => ipcRenderer.invoke('openai-status'),
  testAndSave: key => ipcRenderer.invoke('openai-test-save', key),
  disconnect: () => ipcRenderer.invoke('openai-disconnect')
})
