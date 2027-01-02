const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('localProfile', {
  load: () => ipcRenderer.invoke('local-profile-load'),
  save: profile => ipcRenderer.invoke('local-profile-save', profile),
})

contextBridge.exposeInMainWorld('localImages', {
  managerStatus: () => ipcRenderer.invoke('local-image-manager', 'status'),
  install: target => ipcRenderer.invoke('local-image-manager', 'install', target),
  cancelInstall: () => ipcRenderer.invoke('local-image-manager', 'cancel'),
  getOutputFolder: () => ipcRenderer.invoke('local-image-folder', 'get'),
  setStorageMode: mode => ipcRenderer.invoke('local-image-folder', 'mode', mode),
  chooseOutputFolder: () => ipcRenderer.invoke('local-image-folder', 'choose'),
  resetOutputFolder: () => ipcRenderer.invoke('local-image-folder', 'reset'),
  listCheckpoints: () => ipcRenderer.invoke('local-image-checkpoints'),
  read: (chatId, turnId) => ipcRenderer.invoke('local-reply-image', chatId, turnId),
})

contextBridge.exposeInMainWorld('chatModelManager', {
  managerStatus: () => ipcRenderer.invoke('local-chat-manager', 'status'),
  install: target => ipcRenderer.invoke('local-chat-manager', 'install', target),
  verifyProjector: id => ipcRenderer.invoke('local-chat-manager', 'verify-projector', id),
  cancelInstall: () => ipcRenderer.invoke('local-chat-manager', 'cancel'),
})

contextBridge.exposeInMainWorld('localModelLibrary', {
  list: () => ipcRenderer.invoke('local-model-list'),
  runtimeStatus: () => ipcRenderer.invoke('local-model-runtime-status'),
  setIdleMinutes: minutes => ipcRenderer.invoke('local-model-set-idle-minutes', minutes),
  load: (id, backend, vision, requestId) => ipcRenderer.invoke('local-model-load', id, backend, vision, requestId),
  switchModel: (expectedId, id, backend, vision, requestId) =>
    ipcRenderer.invoke('local-model-switch', expectedId, id, backend, vision, requestId),
  cancelLoad: (id, requestId) => ipcRenderer.invoke('local-model-cancel-load', id, requestId),
  unload: () => ipcRenderer.invoke('local-model-unload'),
  add: category => ipcRenderer.invoke('local-model-add', category),
  update: (id, name, category) => ipcRenderer.invoke('local-model-update', id, name, category),
  relink: id => ipcRenderer.invoke('local-model-relink', id),
  remove: id => ipcRenderer.invoke('local-model-remove', id),
})

contextBridge.exposeInMainWorld('codingRepository', {
  chooseNew: draftId => ipcRenderer.invoke('coding-repository-choose-new', draftId),
  discardNew: draftId => ipcRenderer.invoke('coding-repository-discard-new', draftId),
  create: (draftId, name, paths, logo) => ipcRenderer.invoke('coding-repository-create', draftId, name, paths, logo),
  sources: projectId => ipcRenderer.invoke('coding-repository-sources', projectId),
  access: (projectId, destination) => ipcRenderer.invoke('coding-repository-access', projectId, destination),
  trust: projectId => ipcRenderer.invoke('coding-repository-trust', projectId),
  revokeTrust: projectId => ipcRenderer.invoke('coding-repository-revoke-trust', projectId),
  explore: (projectId, requestId, sources, question, manual, access) =>
    access === undefined
      ? ipcRenderer.invoke('coding-repository-explore', projectId, requestId, sources, question, manual)
      : ipcRenderer.invoke('coding-repository-agent-explore', projectId, requestId, sources, question, manual, access),
  cancelExplore: (projectId, requestId) => ipcRenderer.invoke('coding-repository-cancel-explore', projectId, requestId),
  onExploreProgress: callback => {
    const listener = (_event, progress) => callback(progress)
    ipcRenderer.on('coding-repository-progress', listener)
    return () => ipcRenderer.removeListener('coding-repository-progress', listener)
  },
  list: (projectId, sourcePath, relativePath) =>
    ipcRenderer.invoke('coding-repository-list', projectId, sourcePath, relativePath),
  preview: (projectId, sourcePath, relativePath) =>
    ipcRenderer.invoke('coding-repository-preview', projectId, sourcePath, relativePath),
  organize: (projectId, change) => ipcRenderer.invoke('coding-repository-organize', projectId, change),
  archiveChats: projectId => ipcRenderer.invoke('coding-repository-archive-chats', projectId),
  read: projectId => ipcRenderer.invoke('coding-repository-read', projectId),
  choose: projectId => ipcRenderer.invoke('coding-repository-choose', projectId),
  save: (projectId, name, paths, logo) => ipcRenderer.invoke('coding-repository-save', projectId, name, paths, logo),
  discard: projectId => ipcRenderer.invoke('coding-repository-discard', projectId),
  remove: projectId => ipcRenderer.invoke('coding-repository-remove', projectId),
})

contextBridge.exposeInMainWorld('desktopChats', {
  projects: workspace => ipcRenderer.invoke('desktop-projects-list', workspace),
  createProject: (name, workspace, logo) => ipcRenderer.invoke('desktop-project-create', name, workspace, logo),
  renameProject: (id, name, workspace) => ipcRenderer.invoke('desktop-project-rename', id, name, workspace),
  deleteProject: id => ipcRenderer.invoke('desktop-project-delete', id),
  projectContext: id => ipcRenderer.invoke('desktop-project-context', id),
  saveInstructions: (id, instructions) => ipcRenderer.invoke('desktop-project-instructions', id, instructions),
  addProjectFiles: (id, files) => ipcRenderer.invoke('desktop-project-files-add', id, files),
  projectFile: (id, fileId) => ipcRenderer.invoke('desktop-project-file', id, fileId),
  removeProjectFile: (id, fileId) => ipcRenderer.invoke('desktop-project-file-remove', id, fileId),
  canvasDocuments: () => ipcRenderer.invoke('desktop-canvas-documents-list'),
  createCanvasDocument: (title, content) => ipcRenderer.invoke('desktop-canvas-document-create', title, content),
  canvasDocument: id => ipcRenderer.invoke('desktop-canvas-document-load', id),
  saveCanvasDocument: (id, title, content, version) =>
    ipcRenderer.invoke('desktop-canvas-document-save', id, title, content, version),
  deleteCanvasDocument: (id, version) => ipcRenderer.invoke('desktop-canvas-document-delete', id, version),
  documents: id => ipcRenderer.invoke('desktop-documents-list', id),
  createDocument: (id, title, content) => ipcRenderer.invoke('desktop-document-create', id, title, content),
  document: (id, documentId) => ipcRenderer.invoke('desktop-document-load', id, documentId),
  saveDocument: (id, documentId, title, content, version) =>
    ipcRenderer.invoke('desktop-document-save', id, documentId, title, content, version),
  deleteDocument: (id, documentId, version) => ipcRenderer.invoke('desktop-document-delete', id, documentId, version),
  list: workspace => ipcRenderer.invoke('desktop-chats-list', workspace),
  load: (chatId, workspace) => ipcRenderer.invoke('desktop-chat-load', chatId, workspace),
  lockLocal: (chatId, previousTurnId, accountKey) =>
    ipcRenderer.invoke('desktop-chat-lock-local', chatId, previousTurnId, accountKey),
  bindChatGPT: (chatId, accountKey, previousTurnId) =>
    ipcRenderer.invoke('desktop-chat-bind-chatgpt', chatId, accountKey, previousTurnId),
  image: (chatId, turnId, position) => ipcRenderer.invoke('desktop-chat-image', chatId, turnId, position),
  update: (chatId, changes, workspace) => ipcRenderer.invoke('desktop-chat-update', chatId, changes, workspace),
  moveToCoding: (chatId, projectId) => ipcRenderer.invoke('desktop-chat-move-to-coding', chatId, projectId),
  delete: (chatId, workspace) => ipcRenderer.invoke('desktop-chat-delete', chatId, workspace),
  generateTitle: (chatId, turnId) => ipcRenderer.invoke('desktop-chat-title', chatId, turnId),
  branch: (chatId, turnId, question, model, files) => ipcRenderer.invoke('desktop-chat-branch', chatId, turnId, question, model, files),
  save: (chatId, turnId, question, reply, model, files, projectId, options) =>
    ipcRenderer.invoke('desktop-turn-save', chatId, turnId, question, reply, model, files, projectId, options)
})

contextBridge.exposeInMainWorld('chatGPTModelPreference', {
  read: () => ipcRenderer.invoke('chatgpt-model-preference-read'),
  save: (accountKey, model, effort) => ipcRenderer.invoke('chatgpt-model-preference-save', accountKey, model, effort)
})
contextBridge.exposeInMainWorld('codexModelPreference', {
  read: () => ipcRenderer.invoke('codex-model-preference-read'),
  save: (accountKey, model, effort) => ipcRenderer.invoke('codex-model-preference-save', accountKey, model, effort)
})
contextBridge.exposeInMainWorld('detectCodexCli', () => ipcRenderer.invoke('codex-cli-detect'))
contextBridge.exposeInMainWorld('testCodexConnection', () => ipcRenderer.invoke('codex-connection-test'))
contextBridge.exposeInMainWorld('testCodexPlan', () => ipcRenderer.invoke('codex-plan-test'))
contextBridge.exposeInMainWorld('listCodexModels', refresh => ipcRenderer.invoke('codex-models', refresh === true))
contextBridge.exposeInMainWorld('onCodexModelsChanged', callback => {
  const listener = (_, result) => callback(result)
  ipcRenderer.on('codex-models-changed', listener)
  return () => ipcRenderer.removeListener('codex-models-changed', listener)
})
contextBridge.exposeInMainWorld('sendCodexMessage', (requestId, input) => ipcRenderer.invoke('codex-turn', requestId, input))
contextBridge.exposeInMainWorld('listChatGPTModels', refresh => ipcRenderer.invoke('chatgpt-models', refresh === true))
contextBridge.exposeInMainWorld('listOpenAIModels', refresh => ipcRenderer.invoke('openai-models', refresh === true))
contextBridge.exposeInMainWorld('listReceiptModels', refresh => ipcRenderer.invoke('openai-receipt-models', refresh === true))
contextBridge.exposeInMainWorld('scanOpenAIReceipt', (model, image) => ipcRenderer.invoke('openai-receipt-scan', model, image))
contextBridge.exposeInMainWorld('cancelReceiptScan', () => ipcRenderer.invoke('openai-receipt-cancel'))
contextBridge.exposeInMainWorld('onOpenAIKeyChanging', callback => {
  const listener = (_, operation) => callback(operation)
  ipcRenderer.on('openai-key-changing', listener)
  return () => ipcRenderer.removeListener('openai-key-changing', listener)
})
contextBridge.exposeInMainWorld('onOpenAIModelsChanged', callback => {
  const listener = () => callback()
  ipcRenderer.on('openai-models-changed', listener)
  return () => ipcRenderer.removeListener('openai-models-changed', listener)
})
contextBridge.exposeInMainWorld('generateOpenAIImage', (requestId, input) =>
  ipcRenderer.invoke('generate-openai-image', requestId, input))
contextBridge.exposeInMainWorld('askLlama', (requestId, input) => ipcRenderer.invoke('ask-llama', requestId, input))
contextBridge.exposeInMainWorld('previewLocalSheet', file => ipcRenderer.invoke('preview-local-sheet', file))
contextBridge.exposeInMainWorld('askChatGPT', (requestId, input) => ipcRenderer.invoke('ask-chatgpt', requestId, input))
contextBridge.exposeInMainWorld('askRedstein', (question, chatId, requestId, model, reasoningEffort, accountKey, speed) =>
  ipcRenderer.invoke('ask-redstein', question, chatId, requestId, model, reasoningEffort, accountKey, speed))
contextBridge.exposeInMainWorld('stopRedstein', requestId => ipcRenderer.invoke('stop-redstein', requestId))
contextBridge.exposeInMainWorld('openChatSource', href => ipcRenderer.invoke('open-chat-source', href))
contextBridge.exposeInMainWorld('openChatGPTUsage', () => ipcRenderer.invoke('open-chatgpt-usage'))
contextBridge.exposeInMainWorld('onRedsteinUpdate', callback => {
  const listener = (_event, requestId, update) => callback(requestId, update)
  ipcRenderer.on('redstein-update', listener)
  return () => ipcRenderer.removeListener('redstein-update', listener)
})

contextBridge.exposeInMainWorld('chatGPTSignIn', {
  account: () => ipcRenderer.invoke('chatgpt-sign-in-account'),
  start: () => ipcRenderer.invoke('chatgpt-sign-in-start'),
  cancel: () => ipcRenderer.invoke('chatgpt-sign-in-cancel'),
  disconnect: () => ipcRenderer.invoke('chatgpt-sign-in-disconnect')
})

contextBridge.exposeInMainWorld('openAISettings', {
  status: () => ipcRenderer.invoke('openai-status'),
  testAndSave: key => ipcRenderer.invoke('openai-test-save', key),
  disconnect: () => ipcRenderer.invoke('openai-disconnect')
})
