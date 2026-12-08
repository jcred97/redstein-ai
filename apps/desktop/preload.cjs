const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('openAISettings', {
  status: () => ipcRenderer.invoke('openai-status'),
  testAndSave: key => ipcRenderer.invoke('openai-test-save', key),
  disconnect: () => ipcRenderer.invoke('openai-disconnect')
})
