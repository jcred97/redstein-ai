const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('askRedstein', question => ipcRenderer.invoke('ask-redstein', question))

contextBridge.exposeInMainWorld('openAISettings', {
  status: () => ipcRenderer.invoke('openai-status'),
  testAndSave: key => ipcRenderer.invoke('openai-test-save', key),
  disconnect: () => ipcRenderer.invoke('openai-disconnect')
})
