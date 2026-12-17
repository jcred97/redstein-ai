const path = require('node:path')
const { app, BrowserWindow, dialog, ipcMain, nativeTheme, safeStorage, shell } = require('electron')
const { createLocalApi } = require('./local-api.cjs')
const { createChatGPTSignIn } = require('./auth/chatgpt-sign-in.cjs')
const { createChatGPTStorage } = require('./auth/chatgpt-storage.cjs')
const { createApiClient } = require('./ipc/api-client.cjs')
const { registerChatHandlers } = require('./ipc/chat-handlers.cjs')
const { registerProviderHandlers } = require('./ipc/provider-handlers.cjs')

const localApi = createLocalApi()
const { startLocalApi, apiRequest } = createApiClient(localApi)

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
    title: 'Redstein',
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
  window.webContents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(window, {
      type: 'warning', buttons: ['Stay in Redstein', 'Discard and close'], defaultId: 0, cancelId: 0,
      message: 'You have unsaved changes.',
      detail: 'Closing now may lose a chat reply or Canvas edits. Stay to finish saving.'
    })
    if (choice === 1) event.preventDefault()
  })
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  registerChatHandlers({ ipcMain, window, shell, apiRequest })
  const directory = app.getPath('userData')
  const chatGPTSignIn = createChatGPTSignIn({
    directory,
    storage: createChatGPTStorage({ directory, safeStorage }),
    openExternal: url => shell.openExternal(url)
  })
  registerProviderHandlers({ ipcMain, window, apiRequest, chatGPTSignIn })

  window.once('ready-to-show', () => window.show())
  const devPort = process.argv.find(arg => /^--desktop-dev-port=\d+$/.test(arg))
  if (!app.isPackaged && devPort) {
    window.loadURL(`http://127.0.0.1:${devPort.split('=')[1]}`)
  } else {
    window.loadFile(path.join(__dirname, '..', 'out', 'index.html'))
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
function stopBeforeQuit(event) {
  event.preventDefault()
  stopping ??= localApi.stop().catch(error => console.error(error.message)).finally(() => {
    app.off('will-quit', stopBeforeQuit)
    app.quit()
  })
}
app.on('will-quit', stopBeforeQuit)
