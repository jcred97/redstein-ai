const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('desktopChats', {
  list: () => ipcRenderer.invoke('desktop-chats-list'),
  load: chatId => ipcRenderer.invoke('desktop-chat-load', chatId),
  delete: chatId => ipcRenderer.invoke('desktop-chat-delete', chatId),
  generateTitle: (chatId, turnId) => ipcRenderer.invoke('desktop-chat-title', chatId, turnId),
  save: (chatId, turnId, question, reply) => ipcRenderer.invoke('desktop-turn-save', chatId, turnId, question, reply)
})

contextBridge.exposeInMainWorld('askRedstein', (question, chatId, requestId) =>
  ipcRenderer.invoke('ask-redstein', question, chatId, requestId))
contextBridge.exposeInMainWorld('stopRedstein', requestId => ipcRenderer.invoke('stop-redstein', requestId))
contextBridge.exposeInMainWorld('openChatSource', href => ipcRenderer.invoke('open-chat-source', href))
contextBridge.exposeInMainWorld('onRedsteinUpdate', callback => {
  const listener = (_event, requestId, update) => callback(requestId, update)
  ipcRenderer.on('redstein-update', listener)
  return () => ipcRenderer.removeListener('redstein-update', listener)
})

contextBridge.exposeInMainWorld('openAISettings', {
  status: () => ipcRenderer.invoke('openai-status'),
  testAndSave: key => ipcRenderer.invoke('openai-test-save', key),
  disconnect: () => ipcRenderer.invoke('openai-disconnect')
})
