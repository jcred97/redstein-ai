const path = require('node:path')
const { app, BrowserWindow, ipcMain, nativeTheme } = require('electron')

async function providerRequest(options) {
  try {
    const response = await fetch('http://127.0.0.1:8000/api/providers/openai', {
      ...options, redirect: 'error', signal: AbortSignal.timeout(15000)
    })
    const data = await response.json().catch(() => ({}))
    if (response.ok) return { suffix: data.key_suffix }
    return { error: typeof data.detail === 'string' ? data.detail : 'The local API could not complete the request.' }
  } catch {
    return { error: 'Could not reach the local API. Start FastAPI and try again.' }
  }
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
  window.once('ready-to-show', () => window.show())
  const devPort = process.argv.find(arg => /^--desktop-dev-port=\d+$/.test(arg))
  if (!app.isPackaged && devPort) {
    window.loadURL(`http://127.0.0.1:${devPort.split('=')[1]}`)
  } else {
    window.loadFile(path.join(__dirname, 'out', 'index.html'))
  }
})

app.on('window-all-closed', () => app.quit())
