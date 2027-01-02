import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { setImmediate } from 'node:timers/promises'
import { runInNewContext } from 'node:vm'
import { expect, test, vi } from 'vitest'
import { registerProviderHandlers } from '../electron/ipc/provider-handlers.cjs'
import { createModelRuntime } from '../electron/local-models/runtime.cjs'
import { registerLocalModelHandlers } from '../electron/ipc/local-model-handlers.cjs'
import { supportsRepositoryTools } from '../electron/agents/codex-agent.cjs'

const main = readFileSync('electron/main.cjs', 'utf8')

function startDesktop(detectCodexCli, stopServer, registerModels = registerLocalModelHandlers) {
  const app = Object.assign(new EventEmitter(), {
    getVersion: () => '1.0.0', getPath: vi.fn(), requestSingleInstanceLock: () => true,
    whenReady: () => Promise.resolve(), quit: vi.fn(),
  })
  const handlers = new Map()
  const ipcMain = { handle: (name, handler) => handlers.set(name, handler) }
  const mainFrame = {}
  class BrowserWindow extends EventEmitter {
    webContents = Object.assign(new EventEmitter(), { mainFrame, setWindowOpenHandler: vi.fn() })
    removeMenu() {}
    loadFile() {}
  }
  const stopApi = vi.fn().mockResolvedValue(undefined)
  const comfy = { start: vi.fn().mockResolvedValue(true), stop: vi.fn().mockResolvedValue(undefined) }
  const modules = {
    './local-models/comfy-runtime.cjs': { createComfyRuntime: () => comfy, configuredRoot: vi.fn() },
    './local-models/image-manager.cjs': { createImageManager: () => ({ stop: vi.fn() }) },
    './local-models/model-paths.cjs': { installLocation: vi.fn() },
    './local-models/chat-manager.cjs': { createChatManager: () => ({ stop: vi.fn(), isBusy: () => false }) },
    './ipc/image-manager-handlers.cjs': { registerImageManager: vi.fn() },
    'node:path': path,
    electron: { app, BrowserWindow, ipcMain, nativeTheme: {} },
    './local-api.cjs': { createLocalApi: () => ({ stop: stopApi }) },
    './auth/chatgpt-sign-in.cjs': { createChatGPTSignIn: () => ({ onCodexCatalogExpired: vi.fn() }) },
    './auth/chatgpt-storage.cjs': { createChatGPTStorage: vi.fn() },
    './auth/chatgpt-check.cjs': {},
    './agents/codex-agent.cjs': { supportsRepositoryTools },
    './ipc/api-client.cjs': { createApiClient: () => ({ startLocalApi: vi.fn() }) },
    './ipc/chat-handlers.cjs': { registerChatHandlers: vi.fn() },
    './local-models/runtime.cjs': { createModelRuntime },
    './ipc/local-model-handlers.cjs': { registerLocalModelHandlers: registerModels },
    './ipc/provider-handlers.cjs': { registerProviderHandlers },
    './ipc/profile-handlers.cjs': { registerProfileHandlers: vi.fn() },
    './codex/detection.cjs': { detectCodexCli },
    './codex/app-server.cjs': { createCodexServerCheck: () => ({ stop: stopServer }) },
  }
  runInNewContext(main, {
    require: name => modules[name], __dirname: 'electron', process: { argv: [], platform: 'win32' },
  })
  return { app, stopApi, handlers, comfy, registerChat: modules['./ipc/chat-handlers.cjs'].registerChatHandlers,
    detect: () => handlers.get('codex-cli-detect')({ senderFrame: mainFrame }) }
}

test('desktop passes the Codex repository capability to chat handlers', async () => {
  const { registerChat } = startDesktop(vi.fn(), vi.fn())
  await setImmediate()
  expect(registerChat).toHaveBeenCalledWith(expect.objectContaining({ supportsRepositoryTools }))
})

test('desktop registers the local model library without starting a model', async () => {
  const { handlers } = startDesktop(vi.fn(), vi.fn())
  await setImmediate()
  for (const action of ['list', 'add', 'update', 'remove', 'relink', 'load', 'unload', 'runtime-status']) {
    expect(handlers.get('local-model-' + action)).toBeTypeOf('function')
  }
})

test('repeated quit waits for the local model server to close', async () => {
  const cleanup = Promise.withResolvers()
  const stopModels = vi.fn(() => cleanup.promise)
  const { app } = startDesktop(vi.fn(), vi.fn(), () => stopModels)
  await setImmediate()
  const preventDefault = vi.fn()
  app.emit('will-quit', { preventDefault })
  app.emit('will-quit', { preventDefault })
  await setImmediate()
  expect(stopModels).toHaveBeenCalledOnce()
  expect(app.quit).not.toHaveBeenCalled()
  cleanup.resolve()
  await setImmediate()
  expect(app.quit).toHaveBeenCalledOnce()
})

test.each(['CLI detection', 'server cleanup'])('repeated quit waits for pending %s', async pending => {
  const detection = Promise.withResolvers()
  const cleanup = Promise.withResolvers()
  const detectCodexCli = vi.fn(() => detection.promise)
  const stopServer = vi.fn(() => cleanup.promise)
  const { app, stopApi, detect } = startDesktop(detectCodexCli, stopServer)
  await setImmediate()
  const result = detect()
  await setImmediate()
  expect(detectCodexCli).toHaveBeenCalledOnce()

  const preventDefault = vi.fn()
  app.emit('will-quit', { preventDefault })
  app.emit('will-quit', { preventDefault })
  expect(preventDefault).toHaveBeenCalledTimes(2)
  expect(stopApi).toHaveBeenCalledOnce()
  expect(stopServer).toHaveBeenCalledOnce()

  if (pending === 'CLI detection') cleanup.resolve()
  else {
    detection.resolve({ status: 'missing' })
    await result
    expect(await detect()).toEqual({ status: 'unavailable' })
    expect(detectCodexCli).toHaveBeenCalledOnce()
  }
  await setImmediate()
  expect(app.quit).not.toHaveBeenCalled()

  if (pending === 'CLI detection') detection.resolve({ status: 'missing' })
  else cleanup.resolve()
  expect(await result).toEqual({ status: 'missing' })
  await setImmediate()
  expect(app.listenerCount('will-quit')).toBe(0)
  expect(app.quit).toHaveBeenCalledOnce()
})

test('desktop starts the image server once and waits for its exit on repeated quit', async () => {
  const { app, comfy, registerChat } = startDesktop(vi.fn(), vi.fn())
  await setImmediate()
  expect(comfy.start).toHaveBeenCalledOnce()
  expect(registerChat.mock.calls[0][0].comfyReady).toBe(comfy.start.mock.results[0].value)
  const closed = Promise.withResolvers()
  comfy.stop.mockReturnValue(closed.promise)
  const preventDefault = vi.fn()
  app.emit('will-quit', { preventDefault })
  app.emit('will-quit', { preventDefault })
  await setImmediate()
  expect(comfy.stop).toHaveBeenCalledOnce()
  expect(app.quit).not.toHaveBeenCalled()
  closed.resolve()
  await setImmediate()
  expect(app.quit).toHaveBeenCalledOnce()
})
