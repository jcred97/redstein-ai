const path = require('node:path')
const { app, BrowserWindow, ipcMain, nativeTheme } = require('electron')

async function apiRequest(route, options, timeout = 15000) {
  try {
    const deadline = AbortSignal.timeout(timeout)
    const signal = options?.signal ? AbortSignal.any([deadline, options.signal]) : deadline
    const response = await fetch(`http://127.0.0.1:8000/api/${route}`, {
      ...options, redirect: 'error', signal
    })
    const data = await response.json().catch(() => ({}))
    if (response.ok) return { data }
    return { error: typeof data.detail === 'string' ? data.detail : 'The local API could not complete the request.' }
  } catch (error) {
    if (error.name === 'TimeoutError') return { error: 'The request timed out. Try again.' }
    return { error: 'Could not reach the local API. Start FastAPI and try again.' }
  }
}

async function providerRequest(options) {
  const result = await apiRequest('providers/openai', options)
  return result.error ? result : { suffix: result.data.key_suffix }
}

app.whenReady().then(() => {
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
  let pendingChange
  async function changeProvider(options) {
    if (pendingChange) return { error: 'A provider change is already in progress.' }
    pendingChange = providerRequest(options)
    try { return await pendingChange } finally { pendingChange = undefined }
  }
  ipcMain.handle('openai-status', async () => {
    if (pendingChange) await pendingChange
    return providerRequest()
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
  let activeAsk
  function stopActiveAsk() {
    activeAsk?.controller.abort()
    activeAsk = undefined
  }
  window.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) stopActiveAsk()
  })
  window.webContents.once('destroyed', stopActiveAsk)
  ipcMain.handle('stop-redstein', (event, requestId) => {
    if (event.senderFrame === window.webContents.mainFrame && activeAsk?.id === requestId) stopActiveAsk()
  })
  ipcMain.handle('ask-redstein', async (event, question, requestId) => {
    if (event.senderFrame !== window.webContents.mainFrame || typeof question !== 'string' || !question.trim()
        || typeof requestId !== 'string' || !requestId) {
      return { error: 'Enter a question to send.' }
    }
    if (activeAsk) return { error: 'A reply is already in progress.' }
    const controller = new AbortController()
    activeAsk = { id: requestId, controller }
    let result
    try {
      result = await apiRequest('ask', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: question.trim() }), signal: controller.signal
      }, 90000)
    } finally {
      if (activeAsk?.controller === controller) activeAsk = undefined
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
})

app.on('window-all-closed', () => app.quit())
