const path = require('node:path')
const { app, BrowserWindow, dialog, ipcMain, nativeImage, nativeTheme, safeStorage, shell } = require('electron')
const { createLocalApi } = require('./local-api.cjs')
const { createChatGPTSignIn } = require('./auth/chatgpt-sign-in.cjs')
const { createChatGPTStorage } = require('./auth/chatgpt-storage.cjs')
const { createApiClient } = require('./ipc/api-client.cjs')
const { registerChatHandlers } = require('./ipc/chat-handlers.cjs')
const { createComfyRuntime, configuredRoot } = require('./local-models/comfy-runtime.cjs')
const { createImageManager } = require('./local-models/image-manager.cjs')
const { createChatManager } = require('./local-models/chat-manager.cjs')
const { installLocation } = require('./local-models/model-paths.cjs')
const { registerImageManager } = require('./ipc/image-manager-handlers.cjs')
const { createModelRuntime } = require('./local-models/runtime.cjs')
const { registerLocalModelHandlers } = require('./ipc/local-model-handlers.cjs')
const { registerProviderHandlers } = require('./ipc/provider-handlers.cjs')
const { registerProfileHandlers } = require('./ipc/profile-handlers.cjs')
const { detectCodexCli } = require('./codex/detection.cjs')
const { createCodexServerCheck } = require('./codex/app-server.cjs')
const { checkChatGPT } = require('./auth/chatgpt-check.cjs')
const { supportsRepositoryTools } = require('./agents/codex-agent.cjs')

const localApi = createLocalApi({ isPackaged: app.isPackaged, resourcesPath: process.resourcesPath })
const codexOptions = {
  isPackaged: app.isPackaged,
  resourcesPath: app.isPackaged ? process.resourcesPath : path.join(__dirname, '../build/resources'),
  version: app.getVersion()
}
const codexServer = createCodexServerCheck(codexOptions, {
  async askRetry(signal) {
    const { response } = await dialog.showMessageBox({
      type: 'warning', signal, buttons: ['Retry stop', 'Keep waiting'], defaultId: 0, cancelId: 1,
      message: 'Codex is taking longer than expected to stop.',
      detail: 'Redstein must wait for Codex to close before starting another request or quitting. Retrying the stop will not resend your message.',
    })
    return response === 0
  }
})
let detection
let stopLocalModels
let comfy
let imageManager
const { startLocalApi, apiRequest } = createApiClient(localApi)
const checkingChatGPT = !app.isPackaged && process.argv.includes('--check-chatgpt')
const checkingExploration = !app.isPackaged && process.argv.includes('--check-codex-exploration')

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    const window = BrowserWindow.getAllWindows()[0]
    if (window?.isMinimized()) window.restore()
    window?.focus()
  })
  if (checkingChatGPT || checkingExploration) {
    app.whenReady().then(async () => {
      const result = checkingExploration
        ? await require('./check-codex-exploration.cjs').checkExploration(desktopSignIn(), codexServer)
        : await checkChatGPT(desktopSignIn())
      console.log(result.message)
      app.exit(result.ok ? 0 : 1)
    }).catch(() => {
      console.error('Could not start the ChatGPT check.')
      app.exit(1)
    })
  } else {
    app.whenReady().then(openDesktop)
  }
} else if (checkingChatGPT || checkingExploration) {
  console.error('Close Redstein before running the ChatGPT check.')
  app.exit(1)
} else {
  app.quit()
}

function desktopSignIn() {
  const directory = app.getPath('userData')
  return createChatGPTSignIn({
    directory,
    storage: createChatGPTStorage({ directory, safeStorage }),
    openExternal: url => shell.openExternal(url)
  })
}

function openDesktop() {
  void startLocalApi()
  nativeTheme.themeSource = 'dark'
  const window = new BrowserWindow({
    title: 'Redstein',
    width: 1100,
    height: 760,
    ...(process.platform === 'win32' && {
      icon: path.join(__dirname, 'redstein.ico'),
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
  const chatGPTSignIn = desktopSignIn()
  const directory = app.getPath('userData')
  const loadProfile = registerProfileHandlers({ ipcMain, window, directory, apiRequest })
  const desktop = path.resolve(__dirname, '..')
  imageManager = createImageManager({
    directory: installLocation(app.isPackaged, process.execPath, desktop, 'image'),
    externalRoot: configuredRoot(directory),
  })
  registerImageManager(ipcMain, window, imageManager)
  comfy = createComfyRuntime({ directory, root: imageManager.root })
  const comfyReady = comfy.start()
  const chatDirectory = installLocation(app.isPackaged, process.execPath, desktop, 'chat')
  const runtime = createModelRuntime({ directory, chatDirectory, resources: codexOptions.resourcesPath, loadProfile })
  const manager = createChatManager({ directory: chatDirectory, profile: directory, runtime })
  stopLocalModels = registerLocalModelHandlers({ ipcMain, window, dialog, directory, runtime, manager })
  const { runCodexTurn, apiChatSignal } = registerProviderHandlers({
    ipcMain, window, shell, apiRequest, chatGPTSignIn,
    detectCodexCli: () => {
      if (stopping) return { status: 'unavailable' }
      detection = detectCodexCli(codexOptions)
      return detection
    },
    testCodexConnection: codexServer.test,
    testCodexPlan: codexServer.testPlan,
    listCodexModels: codexServer.listModels,
    sendCodexTurn: codexServer.sendTurn
  })
  registerChatHandlers({
    directory, safeStorage, nativeImage, discardPreview: comfy.discardPreview, comfyRoot: imageManager.root,
    ipcMain, window, dialog, shell, apiRequest, chatGPTSignIn, runCodexTurn, apiChatSignal, supportsRepositoryTools, runtime, comfyReady,
  })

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
  stopping ??= Promise.all([
    localApi.stop().catch(error => console.error(error.message)),
    codexServer.stop(),
    stopLocalModels?.(),
    comfy?.stop(),
    imageManager?.stop(),
    detection
  ]).finally(() => {
    app.off('will-quit', stopBeforeQuit)
    app.quit()
  })
}
app.on('will-quit', stopBeforeQuit)
