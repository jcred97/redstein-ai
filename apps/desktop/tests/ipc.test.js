import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { expect, test, vi } from 'vitest'
import { registerChatHandlers } from '../ipc/chat-handlers.cjs'
import { registerProviderHandlers } from '../ipc/provider-handlers.cjs'
import { createApiClient } from '../ipc/api-client.cjs'

const preload = readFileSync('preload.cjs', 'utf8')
const chat = '00000000-0000-4000-8000-000000000001'
const turn = '00000000-0000-4000-8000-000000000002'
const model = 'gpt-6-luna'
const models = { models: [model], reasoning_efforts: { [model]: ['medium'] } }

function setupBridge(apiRequest = vi.fn()) {
  const handlers = new Map()
  const ipcMain = { handle: (name, handler) => handlers.set(name, handler) }
  const ipcRenderer = new EventEmitter()
  const webContents = new EventEmitter()
  webContents.mainFrame = {}
  webContents.send = (name, ...args) => ipcRenderer.emit(name, {}, ...args)
  const window = { webContents, isDestroyed: () => false }
  const shell = { openExternal: vi.fn() }
  registerChatHandlers({ ipcMain, window, shell, apiRequest })
  registerProviderHandlers({ ipcMain, window, apiRequest })

  const bridge = {}
  const contextBridge = { exposeInMainWorld: (name, value) => { bridge[name] = value } }
  const event = { senderFrame: webContents.mainFrame }
  ipcRenderer.invoke = async (name, ...args) => handlers.get(name)(event, ...args)
  runInNewContext(preload, { require: () => ({ ipcRenderer, contextBridge }) })
  return { bridge, event, webContents, apiRequest, shell }
}

test('other frames cannot access chat history, sources, replies or provider settings', async () => {
  const { bridge, event, apiRequest, shell } = setupBridge()
  event.senderFrame = {}
  const results = await Promise.all([
    bridge.desktopChats.list(), bridge.desktopChats.load(chat), bridge.desktopChats.delete(chat),
    bridge.desktopChats.generateTitle(chat, turn), bridge.desktopChats.save(chat, turn, 'Hi', '', model),
    bridge.askRedstein('Hi', chat, turn, model), bridge.listOpenAIModels(),
    bridge.openAISettings.status(), bridge.openAISettings.testAndSave('test'), bridge.openAISettings.disconnect(),
  ])
  for (const result of results) expect(result.error).toBeTruthy()
  expect(await bridge.openChatSource('https://example.org')).toBe(false)
  expect(shell.openExternal).not.toHaveBeenCalled()
  expect(apiRequest).not.toHaveBeenCalled()
})

test('model requests share one fetch and saving or removing a key invalidates the cache', async () => {
  const { bridge, apiRequest } = setupBridge()
  const changed = vi.fn()
  const unsubscribe = bridge.onOpenAIModelsChanged(changed)
  apiRequest.mockResolvedValue({ data: models })
  expect(await Promise.all([bridge.listOpenAIModels(), bridge.listOpenAIModels()])).toEqual([models, models])
  await bridge.listOpenAIModels()
  expect(apiRequest).toHaveBeenCalledTimes(1)
  await bridge.listOpenAIModels(true)
  expect(apiRequest).toHaveBeenCalledTimes(2)
  apiRequest.mockResolvedValueOnce({ data: { key_suffix: '1234' } })
  expect(await bridge.openAISettings.testAndSave('test-1234')).toEqual({ suffix: '1234' })
  expect(apiRequest).toHaveBeenLastCalledWith('providers/openai', expect.objectContaining({ method: 'PUT' }))
  await bridge.listOpenAIModels()
  expect(apiRequest).toHaveBeenCalledTimes(4)
  await bridge.openAISettings.disconnect()
  expect(apiRequest).toHaveBeenLastCalledWith('providers/openai', { method: 'DELETE' })
  await bridge.listOpenAIModels()
  expect(apiRequest).toHaveBeenCalledTimes(6)
  expect(changed).toHaveBeenCalledTimes(2)
  unsubscribe()
})

test('a model request started before a settings change cannot refill the cache', async () => {
  const { bridge, apiRequest } = setupBridge()
  let finish
  apiRequest.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  const pending = bridge.listOpenAIModels()
  apiRequest.mockResolvedValueOnce({ data: {} })
  await bridge.openAISettings.disconnect()
  finish({ data: models })
  expect(await pending).toHaveProperty('error')
  apiRequest.mockResolvedValueOnce({ error: 'Disconnected' })
  expect(await bridge.listOpenAIModels()).toEqual({ error: 'Disconnected' })
})

test('the preload bridge forwards saved turns and streamed updates with the correct IDs', async () => {
  const { apiRequest } = createApiClient({ ensureReady: async () => {} })
  const { bridge } = setupBridge(apiRequest)
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ title: 'Hi' }))
    .mockResolvedValueOnce(new Response('{"status":"thinking"}\n{"delta":"Hello"}\n{"done":true}\n', {
      headers: { 'Content-Type': 'application/x-ndjson' },
    }))
  vi.stubGlobal('fetch', fetch)
  expect(await bridge.desktopChats.save(chat, turn, 'Hi', '', model)).toEqual({ title: 'Hi' })
  expect(fetch.mock.calls[0][0]).toMatch(`/desktop/chats/${chat}/turns/${turn}`)
  const updates = vi.fn()
  const unsubscribe = bridge.onRedsteinUpdate(updates)
  expect(await bridge.askRedstein('Hi', chat, turn, model, 'medium')).toEqual({ reply: 'Hello' })
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
    question: 'Hi', chat_id: chat, turn_id: turn, model, reasoning_effort: 'medium',
  })
  expect(updates.mock.calls).toEqual([[turn, { status: 'thinking' }], [turn, { delta: 'Hello' }]])
  unsubscribe()
})

test('only the main frame can stop a reply and renderer shutdown cancels remaining work', async () => {
  const { bridge, apiRequest, event, webContents } = setupBridge()
  apiRequest.mockImplementation((_route, { signal }) => new Promise(resolve => {
    signal.addEventListener('abort', () => resolve({ error: 'Reply stopped.' }))
  }))
  const first = bridge.askRedstein('Hi', chat, turn, model)
  const second = bridge.askRedstein('Hello', turn, chat, model)
  event.senderFrame = {}
  await bridge.stopRedstein(turn)
  expect(apiRequest.mock.calls[0][1].signal.aborted).toBe(false)
  event.senderFrame = webContents.mainFrame
  await bridge.stopRedstein(turn)
  expect(await first).toEqual({ error: 'Reply stopped.' })
  expect(apiRequest.mock.calls[1][1].signal.aborted).toBe(false)
  webContents.emit('destroyed')
  expect(await second).toEqual({ error: 'Reply stopped.' })
})
