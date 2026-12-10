const path = require('node:path')
const { app, BrowserWindow, ipcMain, nativeTheme, shell } = require('electron')
const { createLocalApi } = require('./local-api.cjs')

const localApi = createLocalApi()
let startup
function startLocalApi() {
  startup ??= localApi.ensureReady().then(() => null, error => {
    startup = undefined
    return error.message
  })
  return startup
}

async function readReplyStream(response, onUpdate) {
  let buffer = ''
  let reply = ''
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    const lines = (buffer + chunk).split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      if (!line.trim()) continue
      let record
      try {
        record = JSON.parse(line)
      } catch {
        return { error: 'The local API returned an invalid reply stream. Try again.' }
      }
      if (typeof record?.error === 'string') return { error: record.error }
      if (['thinking', 'compacting', 'searching'].includes(record?.status)) {
        onUpdate({ status: record.status })
        continue
      }
      if (record?.done === true) return { data: { reply: record.reply ?? reply } }
      if (typeof record?.delta !== 'string') return { error: 'Unexpected reply from the local API.' }
      reply += record.delta
      onUpdate({ delta: record.delta })
    }
  }
  return { error: 'The reply was interrupted. Try again.' }
}

async function apiRequest(route, options, timeout = 15000, onUpdate) {
  const startupError = await startLocalApi()
  if (startupError) return { error: startupError }
  try {
    const deadline = AbortSignal.timeout(timeout)
    const signal = options?.signal ? AbortSignal.any([deadline, options.signal]) : deadline
    const response = await fetch(`http://127.0.0.1:8000/api/${route}`, {
      ...options, redirect: 'error', signal
    })
    if (response.ok && onUpdate && response.headers.get('content-type')?.includes('application/x-ndjson')) {
      return await readReplyStream(response, onUpdate)
    }
    const data = await response.json().catch(() => ({}))
    if (response.ok) return { data }
    return { error: typeof data.detail === 'string' ? data.detail : 'The local API could not complete the request.' }
  } catch (error) {
    if (options?.signal?.aborted) return { error: 'Reply stopped.' }
    if (error.name === 'TimeoutError') return { error: 'The request timed out. Try again.' }
    startup = undefined
    return { error: 'The connection to the local API was interrupted. Try again.' }
  }
}

async function providerRequest(options) {
  const result = await apiRequest('providers/openai', options)
  return result.error ? result : { suffix: result.data.key_suffix }
}

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0]
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  app.whenReady().then(openDesktop)
} else {
  app.quit()
}

function openDesktop() {
  void startLocalApi()
  nativeTheme.themeSource = 'dark'
  const window = new BrowserWindow({
    title: 'Redstein Desk',
    width: 1100,
    height: 760,
    ...(process.platform === 'win32' && {
      titleBarStyle: 'hidden',
      titleBarOverlay: { color: '#242529', symbolColor: '#f4f2f2', height: 48 }
    }),
    backgroundColor: '#18191c',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs') },
    show: false
  })
  window.removeMenu()
  window.webContents.on('will-navigate', event => event.preventDefault())
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  ipcMain.handle('open-chat-source', async (event, href) => {
    if (event.senderFrame !== window.webContents.mainFrame || typeof href !== 'string') return false
    try {
      const url = new URL(href)
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return false
      await shell.openExternal(url.href)
      return true
    } catch {
      return false
    }
  })
  const isChatId = value => typeof value === 'string'
    && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
  async function historyRequest(route, options, timeout) {
    const result = await apiRequest(`desktop/chats${route}`, options, timeout)
    return result.error ? result : result.data
  }
  ipcMain.handle('desktop-chats-list', event => {
    if (event.senderFrame !== window.webContents.mainFrame) return { error: 'Invalid history request.' }
    return historyRequest('')
  })
  ipcMain.handle('desktop-chat-load', (event, chatId) => {
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(chatId)) {
      return { error: 'Invalid chat.' }
    }
    return historyRequest(`/${chatId}`)
  })
  ipcMain.handle('desktop-chat-delete', (event, chatId) => {
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(chatId)) {
      return { error: 'Invalid chat.' }
    }
    return historyRequest(`/${chatId}`, { method: 'DELETE' })
  })
  ipcMain.handle('desktop-chat-title', (event, chatId, turnId) => {
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(chatId) || !isChatId(turnId)) {
      return { error: 'Invalid chat or turn.' }
    }
    return historyRequest(`/${chatId}/title`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ turn_id: turnId })
    }, 90000)
  })
  ipcMain.handle('desktop-turn-save', (event, chatId, turnId, question, reply, model) => {
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(chatId) || !isChatId(turnId)
        || typeof question !== 'string' || typeof reply !== 'string'
        || (model !== undefined && (typeof model !== 'string' || !model.trim()))) {
      return { error: 'Invalid chat message.' }
    }
    return historyRequest(`/${chatId}/turns/${turnId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question, reply, model })
    })
  })
  let pendingChange
  let cachedModels
  let pendingModels
  async function changeProvider(options) {
    if (pendingChange) return { error: 'A provider change is already in progress.' }
    pendingChange = providerRequest(options)
    try {
      const result = await pendingChange
      if (!result.error) {
        cachedModels = undefined
        pendingModels = undefined
        if (!window.isDestroyed()) window.webContents.send('openai-models-changed')
      }
      return result
    } finally {
      pendingChange = undefined
    }
  }
  ipcMain.handle('openai-status', async () => {
    if (pendingChange) await pendingChange
    return providerRequest()
  })
  async function fetchModels() {
    const result = await apiRequest('providers/openai/models')
    if (result.error) return result
    const { models, reasoning_efforts } = result.data ?? {}
    if (!Array.isArray(models) || !models.every(id => typeof id === 'string' && id.trim()
        && Array.isArray(reasoning_efforts?.[id]) && reasoning_efforts[id].every(level => typeof level === 'string'))) {
      return { error: 'Could not read the available models. Try again.' }
    }
    return { models, reasoning_efforts }
  }
  ipcMain.handle('openai-models', async (event, refresh) => {
    if (event.senderFrame !== window.webContents.mainFrame) return { error: 'Invalid model request.' }
    if (pendingChange) await pendingChange
    if (pendingModels) return pendingModels
    if (cachedModels && refresh !== true) return cachedModels
    cachedModels = undefined
    const request = fetchModels().then(result => {
      if (pendingModels !== request) return { error: 'OpenAI settings changed. Reload the model list.' }
      if (!result.error) cachedModels = result
      return result
    }).finally(() => {
      if (pendingModels === request) pendingModels = undefined
    })
    pendingModels = request
    return request
  })
  ipcMain.handle('openai-test-save', async (event, key) => {
    if (event.senderFrame !== window.webContents.mainFrame || typeof key !== 'string') {
      return { error: 'Invalid Settings request.' }
    }
    return changeProvider({
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: key })
    })
  })
  ipcMain.handle('openai-disconnect', event => {
    if (event.senderFrame !== window.webContents.mainFrame) {
      return { error: 'Invalid Settings request.' }
    }
    return changeProvider({ method: 'DELETE' })
  })
  const activeAsks = new Map()
  function stopAllAsks() {
    for (const { controller } of activeAsks.values()) controller.abort()
    activeAsks.clear()
  }
  window.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) stopAllAsks()
  })
  window.webContents.on('render-process-gone', stopAllAsks)
  window.webContents.once('destroyed', stopAllAsks)
  ipcMain.handle('stop-redstein', (event, requestId) => {
    if (event.senderFrame !== window.webContents.mainFrame) return
    const ask = activeAsks.get(requestId)
    activeAsks.delete(requestId)
    ask?.controller.abort()
  })
  ipcMain.handle('ask-redstein', async (event, question, chatId, requestId, model, reasoningEffort) => {
    if (event.senderFrame !== window.webContents.mainFrame || typeof question !== 'string' || !question.trim()
        || !isChatId(chatId) || !isChatId(requestId)) {
      return { error: 'Enter a question to send.' }
    }
    if (typeof model !== 'string' || !model.trim()) {
      return { error: 'Select a valid model.' }
    }
    if (reasoningEffort !== undefined && typeof reasoningEffort !== 'string') {
      return { error: 'Select a valid intelligence level.' }
    }
    if (activeAsks.has(requestId)) return { error: 'This request is already in progress.' }
    for (const ask of activeAsks.values()) {
      if (ask.chatId === chatId) return { error: 'A reply is already in progress in this chat.' }
    }
    const controller = new AbortController()
    activeAsks.set(requestId, { chatId, controller })
    let result
    try {
      result = await apiRequest('ask', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
        body: JSON.stringify({
          question: question.trim(), chat_id: chatId, turn_id: requestId, model, reasoning_effort: reasoningEffort
        }),
        signal: controller.signal
      }, 300000, update => {
        if (activeAsks.get(requestId)?.controller === controller) window.webContents.send('redstein-update', requestId, update)
      })
    } finally {
      if (activeAsks.get(requestId)?.controller === controller) activeAsks.delete(requestId)
    }
    if (result.error) return result
    const reply = result.data?.reply
    return typeof reply === 'string' && reply.trim()
      ? { reply }
      : { error: 'No reply was received. Try again.' }
  })
  window.once('ready-to-show', () => window.show())
  const devPort = process.argv.find(arg => /^--desktop-dev-port=\d+$/.test(arg))
  if (!app.isPackaged && devPort) {
    window.loadURL(`http://127.0.0.1:${devPort.split('=')[1]}`)
  } else {
    window.loadFile(path.join(__dirname, 'out', 'index.html'))
  }
}

app.on('window-all-closed', () => app.quit())

if (process.send) {
  process.on('message', message => {
    if (message === 'quit') app.quit()
  })
  process.on('disconnect', () => app.quit())
}

let stopping
app.on('before-quit', event => {
  event.preventDefault()
  stopping ??= localApi.stop().catch(error => console.error(error.message)).finally(() => app.exit())
})
