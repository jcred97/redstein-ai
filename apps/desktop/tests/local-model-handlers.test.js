import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { expect, onTestFinished, test, vi } from 'vitest'
import { registerLocalModelHandlers } from '../electron/ipc/local-model-handlers.cjs'
import { createModelRuntime } from '../electron/local-models/runtime.cjs'
import { ggufFixture } from './gguf-fixture'

function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'redstein-library-'))
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
  const file = join(directory, 'tiny.gguf')
  const index = join(directory, 'local-models.json')
  const ollamaRoot = join(directory, 'models')
  writeFileSync(file, ggufFixture())
  const dialog = { showOpenDialog: vi.fn().mockResolvedValue({ canceled: false, filePaths: [file] }) }
  const select = path => dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [path] })
  function open(dependencies) {
    const handlers = new Map()
    const ipcMain = { handle: (name, handler) => handlers.set(name, handler) }
    const webContents = Object.assign(new EventEmitter(), {
      mainFrame: {},
      send: (channel, data) => ipcRenderer.emit(channel, {}, data),
    })
    const event = { sender: webContents, senderFrame: webContents.mainFrame }
    const window = { webContents, isDestroyed: () => false }
    const runtime = createModelRuntime({ directory, resources: 'resources', ...dependencies })
    const stop = registerLocalModelHandlers({ ipcMain, window, dialog, directory, ollamaRoot, runtime })
    const ipcRenderer = Object.assign(new EventEmitter(), {
      invoke: async (channel, ...args) => handlers.get(channel)(event, ...args),
    })
    const bridge = {}
    const contextBridge = { exposeInMainWorld: (name, value) => { bridge[name] = value } }
    runInNewContext(readFileSync('electron/preload.cjs', 'utf8'), { require: () => ({ ipcRenderer, contextBridge }) })
    return { library: bridge.localModelLibrary, handlers, event, webContents, stop, runtime }
  }
  return { ...open(), directory, file, index, dialog, select, open, ollamaRoot }
}

function ollamaFixture() {
  const context = fixture()
  const { ollamaRoot } = context
  const folder = join(ollamaRoot, 'manifests', 'registry.ollama.ai', 'library', 'llama3.1')
  mkdirSync(folder, { recursive: true })
  mkdirSync(join(ollamaRoot, 'blobs'))
  const weights = ggufFixture()
  const hash = createHash('sha256').update(weights).digest('hex')
  const blob = join(ollamaRoot, 'blobs', 'sha256-' + hash)
  const manifest = join(folder, 'latest')
  writeFileSync(blob, weights)
  writeFileSync(manifest, JSON.stringify({
    schemaVersion: 2,
    layers: [{ mediaType: 'application/vnd.ollama.image.model', digest: 'sha256:' + hash, size: weights.length }],
  }))
  return { ...context, manifest, blob }
}

test.each([
  ['standard', 'redsteinStandard', 4920739232, '7b064f5842bf9532c91456deda288a1b672397a54fa729aa665952863033557c'],
  ['uncensored', 'redsteinUncensored', 5627044224, '2ca636d9e81d3d23ca9b60c234fe185d30ec082eeba69ce770fdb0c76559a4f5'],
])('identifies the %s default by fingerprint, availability and category', async (category, flag, size, digest) => {
  const { library, index, file } = fixture()
  await library.add('standard')
  const data = JSON.parse(readFileSync(index, 'utf8'))
  const row = data.models[0]
  row.name = category === 'standard' ? 'Redstein Standard' : 'Redstein Uncensored'
  row.category = category
  row.size = size
  async function flagged() {
    writeFileSync(index, JSON.stringify(data))
    return (await library.list()).models[0][flag]
  }
  expect(await flagged()).toBeUndefined()
  row.sha256 = digest
  row.name = 'My model'
  expect(await flagged()).toBe(true)
  row.category = category === 'standard' ? 'uncensored' : 'standard'
  expect(await flagged()).toBeUndefined()
  row.category = category
  rmSync(file)
  expect(await flagged()).toBeUndefined()
})

test('groups Ollama aliases and skips malformed, adapter and multi-model manifests', async () => {
  const { library, manifest } = ollamaFixture()
  const data = JSON.parse(readFileSync(manifest, 'utf8'))
  copyFileSync(manifest, manifest + '-alias')
  writeFileSync(manifest + '-broken', '{')
  expect((await library.discoverOllama()).candidates).toHaveLength(1)
  rmSync(manifest + '-alias')
  for (const extra of [data.layers[0], { mediaType: 'application/vnd.ollama.image.adapter' }]) {
    writeFileSync(manifest, JSON.stringify({ ...data, layers: [...data.layers, extra] }))
    expect(await library.discoverOllama()).toEqual({ candidates: [] })
  }
})

test('verifies the complete Ollama file even if the header and size match', async () => {
  const { library, blob, index, select } = ollamaFixture()
  select(blob)
  expect(await library.add('standard')).toHaveProperty('error')
  const modified = ggufFixture()
  modified[modified.length - 1] = 1
  writeFileSync(blob, modified)
  const { candidates } = await library.discoverOllama()
  expect(await library.addOllama(candidates[0].id, 'standard')).toHaveProperty('error', expect.stringMatching(/manifest/i))
  expect(existsSync(index)).toBe(false)
})

test('previews Ollama metadata and registers selected weights by reference across restarts', async () => {
  const { library, index, dialog, blob, open, directory } = ollamaFixture()
  const { candidates } = await library.discoverOllama()
  expect(candidates).toEqual([{
    id: expect.any(String), name: 'llama3.1:latest', size: ggufFixture().length,
    architecture: 'llama', quantization: 'Q4_K_M', hasChatTemplate: true,
  }])
  expect(existsSync(index)).toBe(false)
  const { models } = await library.addOllama(candidates[0].id, 'uncensored')
  expect(models).toEqual([{
    ...candidates[0], id: expect.any(String), category: 'uncensored', status: 'available', fileName: 'Ollama model file', storage: 'ollama',
  }])
  expect(JSON.stringify(models)).not.toContain(directory)
  expect(dialog.showOpenDialog).not.toHaveBeenCalled()
  expect(JSON.parse(readFileSync(index, 'utf8')).models[0].path).toBe(blob)
  const restarted = open().library
  expect(await restarted.list()).toEqual({ models })
  expect(await restarted.discoverOllama()).toEqual({ candidates: [] })
  expect(await restarted.remove(models[0].id)).toEqual({ models: [] })
  expect(readFileSync(blob)).toEqual(ggufFixture())
  expect(await library.addOllama(candidates[0].id, 'standard')).toHaveProperty('error')
})

test('copies Ollama weights through the folder picker and reopens the same entry without Ollama', async () => {
  const { library, select, directory, dialog, blob, open } = ollamaFixture()
  const { candidates } = await library.discoverOllama()
  const { models: [{ id }] } = await library.addOllama(candidates[0].id, 'uncensored')
  await library.update(id, 'Keep this name', 'uncensored')
  const requestId = crypto.randomUUID()
  const progress = []
  const unsubscribe = library.onCopyProgress(update => {
    progress.push(update)
    void library.cancelCopy(crypto.randomUUID())
  })
  select(directory)
  const result = await library.copyToRedstein(id, requestId)
  unsubscribe()
  expect(dialog.showOpenDialog.mock.calls[0][1].properties).toContain('openDirectory')
  expect(progress[0]).toEqual({ requestId, percent: 0 })
  expect(progress.at(-1)).toEqual({ requestId, percent: 100 })
  expect(JSON.stringify(result)).not.toContain(directory)
  expect(result.models).toHaveLength(1)
  const [model] = result.models
  expect(model).toMatchObject({ id, name: 'Keep this name', category: 'uncensored', status: 'available' })
  expect(model.storage).toBeUndefined()
  expect(readFileSync(join(directory, model.fileName))).toEqual(readFileSync(blob))
  expect(await library.discoverOllama()).toEqual({ candidates: [] })
  rmSync(blob)
  expect(await open().library.list()).toEqual(result)
  expect(await library.copyToRedstein(id, requestId)).toHaveProperty('error')
  expect(dialog.showOpenDialog).toHaveBeenCalledOnce()
  await library.remove(id)
  expect(readFileSync(join(directory, model.fileName))).toEqual(ggufFixture())
})

test('rejects supplied paths and cancels only the active copy without changing the library', async () => {
  const { library, directory, select, index, dialog, webContents, stop } = ollamaFixture()
  const { candidates } = await library.discoverOllama()
  const { models: [{ id }] } = await library.addOllama(candidates[0].id, 'standard')
  const saved = readFileSync(index, 'utf8')
  const requestId = crypto.randomUUID()
  expect(await library.copyToRedstein(id, directory)).toHaveProperty('error')
  expect(dialog.showOpenDialog).not.toHaveBeenCalled()
  dialog.showOpenDialog.mockResolvedValueOnce({ canceled: true })
  expect(await library.copyToRedstein(id, requestId)).toEqual({ cancelled: true })
  for (const cancel of [() => library.cancelCopy(requestId), () => webContents.emit('render-process-gone'), stop]) {
    select(directory)
    let stopped
    const unsubscribe = library.onCopyProgress(({ percent }) => {
      if (percent === 50) stopped = cancel()
    })
    const copying = library.copyToRedstein(id, requestId)
    expect(await library.remove(id)).toHaveProperty('error')
    expect(await copying).toEqual({ cancelled: true })
    await stopped
    unsubscribe()
    expect(readFileSync(index, 'utf8')).toBe(saved)
  }
})

test('rejects unreviewed, stale and changed Ollama selections without writing the library', async () => {
  const { library, blob, index, webContents, manifest } = ollamaFixture()
  const discover = async () => (await library.discoverOllama()).candidates[0].id
  const first = await discover()
  expect(await library.addOllama(blob, 'standard')).toHaveProperty('error')
  expect(await library.addOllama(first, 'invalid')).toHaveProperty('error')
  const second = await discover()
  expect(await library.addOllama(first, 'standard')).toHaveProperty('error')
  webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  expect(await library.addOllama(second, 'standard')).toHaveProperty('error')
  const third = await discover()
  rmSync(manifest)
  expect(await library.addOllama(third, 'standard')).toHaveProperty('error')
  expect(existsSync(index)).toBe(false)
})

test('excludes manual duplicates and lets a missing Ollama file relink to identical GGUF weights', async () => {
  const { library, blob } = ollamaFixture()
  const { candidates } = await library.discoverOllama()
  const added = await library.add('standard')
  expect(await library.addOllama(candidates[0].id, 'standard')).toHaveProperty('error')
  expect(await library.discoverOllama()).toEqual({ candidates: [] })
  await library.remove(added.models[0].id)
  const fresh = await library.discoverOllama()
  const { models } = await library.addOllama(fresh.candidates[0].id, 'standard')
  rmSync(blob)
  expect((await library.list()).models[0].status).toBe('missing')
  const relinked = { ...models[0], fileName: 'tiny.gguf', storage: undefined }
  expect(await library.relink(models[0].id)).toEqual({ models: [relinked] })
  expect(await library.list()).toEqual({ models: [relinked] })
})

test('registers by reference, keeps file paths in Electron and persists edits across restarts', async () => {
  const { library, directory, file, index, open } = fixture()
  expect(await library.list()).toEqual({ models: [] })
  expect(existsSync(index)).toBe(false)
  const { models } = await library.add('uncensored')
  expect(models).toEqual([{
    id: expect.any(String), name: 'Tiny Llama', fileName: 'tiny.gguf', size: ggufFixture().length,
    architecture: 'llama', quantization: 'Q4_K_M', hasChatTemplate: true,
    category: 'uncensored', status: 'available',
  }])
  expect(JSON.stringify(models)).not.toContain(directory)
  expect(JSON.parse(readFileSync(index, 'utf8')).models[0].sha256).toMatch(/^[0-9a-f]{64}$/)
  expect(await open().library.list()).toEqual({ models })
  const { id } = models[0]
  const updated = await library.update(id, ' Test model ', 'standard')
  expect(updated.models[0]).toEqual({ ...models[0], name: 'Test model', category: 'standard' })
  expect(await open().library.list()).toEqual(updated)
  expect(await library.remove(id)).toEqual({ models: [] })
  expect(await open().library.list()).toEqual({ models: [] })
  expect(readFileSync(file)).toEqual(ggufFixture())
})

test('detects copies, moves and changed weights and only relinks identical contents', async () => {
  const { library, file, select, directory } = fixture()
  const { models } = await library.add('uncensored')
  const original = models[0]
  const copy = join(directory, 'copy.GGUF')
  copyFileSync(file, copy)
  select(copy)
  expect(await library.add('standard')).toHaveProperty('error')
  const other = ggufFixture()
  other[other.length - 1] = 1
  writeFileSync(file, other)
  expect((await library.list()).models[0].status).toBe('changed')
  expect(await library.relink(original.id)).toHaveProperty('error')
  renameSync(file, join(directory, 'other.gguf'))
  expect((await library.list()).models[0].status).toBe('missing')
  select(copy)
  expect(await library.relink(original.id)).toEqual({ models: [{ ...original, fileName: 'copy.GGUF' }] })
})

test('refuses foreign senders, invalid categories and renderer-supplied paths', async () => {
  const { library, handlers, event, file, dialog, index } = fixture()
  for (const handle of handlers.values()) {
    expect(await handle({ ...event, sender: {} }, 'standard')).toHaveProperty('error')
    expect(await handle({ ...event, senderFrame: {} }, 'standard')).toHaveProperty('error')
  }
  expect(await library.add(file)).toHaveProperty('error')
  expect(await library.relink(file)).toHaveProperty('error')
  expect(await library.remove(file)).toHaveProperty('error')
  expect(dialog.showOpenDialog).not.toHaveBeenCalled()
  expect(existsSync(index)).toBe(false)
})

test('cancellation, missing or malformed files and bad edits leave the registry intact', async () => {
  const { library, dialog, index, file, select, directory } = fixture()
  const { models } = await library.add('standard')
  const saved = readFileSync(index, 'utf8')
  dialog.showOpenDialog.mockResolvedValueOnce({ canceled: true })
  expect(await library.add('standard')).toEqual({ cancelled: true })
  select(join(directory, 'absent.gguf'))
  expect(await library.add('standard')).toHaveProperty('error')
  select(index)
  expect(await library.add('standard')).toHaveProperty('error')
  writeFileSync(file, 'GGUF')
  expect(await library.add('standard')).toHaveProperty('error')
  for (const name of ['', '   ', 'a'.repeat(121), null, 'bad\nname']) {
    expect(await library.update(models[0].id, name, 'standard')).toHaveProperty('error')
  }
  expect(await library.update(models[0].id, 'Valid', 'unknown')).toHaveProperty('error')
  expect(readFileSync(index, 'utf8')).toBe(saved)
  writeFileSync(index, '{broken')
  expect(await library.list()).toHaveProperty('error')
  expect(await library.add('standard')).toHaveProperty('error')
  expect(readFileSync(index, 'utf8')).toBe('{broken')
})

test('blocks overlapping mutations and drops a selection after navigation', async () => {
  const { library, dialog, file, webContents } = fixture()
  let finish
  dialog.showOpenDialog.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const pending = library.add('standard')
  await vi.waitFor(() => expect(finish).toBeDefined())
  expect(await library.add('standard')).toHaveProperty('error')
  expect(await library.load(crypto.randomUUID(), 'cpu')).toHaveProperty('error', expect.stringMatching(/wait/i))
  webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  finish({ canceled: false, filePaths: [file] })
  expect(await pending).toEqual({ cancelled: true })
  expect(await library.list()).toEqual({ models: [] })
})

function runtimeFixture(context = fixture()) {
  const closed = Promise.withResolvers()
  const server = { stop: vi.fn(async () => closed.resolve()), closed: closed.promise }
  const memory = { freeRam: 9000, requiredRam: 8000 }
  const unwatch = vi.fn()
  const dependencies = {
    checkMemory: vi.fn().mockResolvedValue(memory),
    watchMemory: vi.fn(() => unwatch),
    verifyBackend: vi.fn().mockResolvedValue('verified.exe'),
    startServer: vi.fn().mockResolvedValue(server),
  }
  return { ...context, ...context.open(dependencies), ...dependencies, memory, server, closed, unwatch }
}

test('loads reviewed Ollama weights by ID and keeps device IDs and file paths in Electron', async () => {
  const { library, blob, memory, checkMemory, verifyBackend, startServer, server, unwatch } = runtimeFixture(ollamaFixture())
  const { candidates } = await library.discoverOllama()
  const { models } = await library.addOllama(candidates[0].id, 'standard')
  const { id } = models[0]
  expect(await library.runtimeStatus()).toEqual({ phase: 'idle' })
  expect(await library.load(blob, 'cpu')).toHaveProperty('error')
  expect(await library.load(id, 'unknown')).toHaveProperty('error')
  expect(checkMemory).not.toHaveBeenCalled()
  checkMemory.mockResolvedValueOnce({ ...memory, gpuId: 'first' }).mockResolvedValueOnce({ ...memory, gpuId: 'second' })
  const ready = { phase: 'ready', id, backend: 'cuda', memory }
  expect(await library.load(id, 'cuda')).toEqual(ready)
  expect(verifyBackend).toHaveBeenCalledWith('resources', 'cuda', expect.anything())
  expect(checkMemory).toHaveBeenCalledTimes(2)
  expect(startServer).toHaveBeenCalledWith({
    executable: 'verified.exe', path: blob, backend: 'cuda', gpuId: 'second', signal: expect.anything(),
  })
  expect(await library.remove(id)).toHaveProperty('error')
  expect(await library.relink(id)).toHaveProperty('error')
  expect(await library.copyToRedstein(id, crypto.randomUUID())).toHaveProperty('error', expect.stringMatching(/unload/i))
  expect(await library.load(id, 'cpu')).toHaveProperty('error')
  expect(await library.runtimeStatus()).toEqual(ready)
  expect(await library.unload()).toEqual({ phase: 'idle' })
  expect(server.stop).toHaveBeenCalledOnce()
  expect(unwatch).toHaveBeenCalledOnce()
  expect(await library.remove(id)).toEqual({ models: [] })
})

test('rechecks the SHA-256, stamp and memory before launch and hides raw failures', async () => {
  const { library, index, file, checkMemory, memory, verifyBackend, startServer } = runtimeFixture()
  const { models: [{ id }] } = await library.add('standard')
  const saved = readFileSync(index, 'utf8')
  const invalid = JSON.parse(saved)
  invalid.models[0].sha256 = '0'.repeat(64)
  writeFileSync(index, JSON.stringify(invalid))
  expect(await library.load(id, 'cpu')).toMatchObject({ phase: 'idle', error: expect.stringMatching(/verified/) })
  writeFileSync(index, saved)
  verifyBackend.mockRejectedValueOnce(new Error(file))
  expect((await library.load(id, 'cpu')).error).not.toContain(file)
  const low = { freeRam: 50, requiredRam: 8000 }
  checkMemory.mockResolvedValueOnce({ ...low, error: 'Low RAM' })
  expect(await library.load(id, 'cpu')).toEqual({ phase: 'idle', id, backend: 'cpu', error: 'Low RAM', memory: low })
  checkMemory.mockResolvedValueOnce(memory).mockResolvedValueOnce({ ...low, error: 'Low RAM' })
  expect(await library.load(id, 'cpu')).toHaveProperty('error', 'Low RAM')
  checkMemory.mockResolvedValueOnce(memory).mockImplementationOnce(async () => {
    writeFileSync(file, 'replaced')
    return memory
  })
  expect(await library.load(id, 'cpu')).toHaveProperty('error', expect.stringMatching(/changed/))
  expect(startServer).not.toHaveBeenCalled()
})

test('cancels during verification and waits for pending cleanup on repeated quit', async () => {
  const { library, stop, verifyBackend, startServer } = runtimeFixture()
  const { models: [{ id }] } = await library.add('standard')
  const checking = Promise.withResolvers()
  verifyBackend.mockReturnValueOnce(checking.promise)
  const loading = library.load(id, 'cpu')
  await vi.waitFor(() => expect(verifyBackend).toHaveBeenCalledOnce())
  expect(await library.runtimeStatus()).toMatchObject({ phase: 'loading', id })
  const cancel = library.unload()
  expect(verifyBackend.mock.calls[0][2].aborted).toBe(true)
  expect(await library.runtimeStatus()).toMatchObject({ phase: 'unloading', id })
  const quitting = Promise.all([stop(), stop()])
  expect(await library.load(id, 'cpu')).toHaveProperty('error')
  checking.resolve('verified.exe')
  const results = await Promise.all([cancel, loading, ...await quitting])
  for (const result of results) expect(result).toEqual({ phase: 'idle' })
  expect(startServer).not.toHaveBeenCalled()
})

test('unloads if weights are replaced while the chat check runs', async () => {
  const { library, file, server, startServer, unwatch } = runtimeFixture()
  const { models: [{ id }] } = await library.add('standard')
  startServer.mockImplementationOnce(async () => {
    writeFileSync(file, 'replaced')
    return server
  })
  expect(await library.load(id, 'cpu')).toMatchObject({ phase: 'idle', error: expect.stringMatching(/changed/) })
  expect(server.stop).toHaveBeenCalledOnce()
  expect(unwatch).toHaveBeenCalledOnce()
})

test('reports safe chat errors and releases the monitor after a cancelled retry', async () => {
  const { LocalServerError } = createRequire(import.meta.url)('../electron/local-models/server.cjs')
  const { library, startServer, unwatch, webContents } = runtimeFixture()
  const { models: [{ id }] } = await library.add('standard')
  startServer.mockRejectedValueOnce(new LocalServerError('Chat check failed.'))
  expect(await library.load(id, 'cpu')).toMatchObject({ phase: 'idle', error: 'Chat check failed.' })
  expect(unwatch).toHaveBeenCalledOnce()
  startServer.mockImplementationOnce(({ signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new LocalServerError('Cancelled')), { once: true })
  }))
  const retry = library.load(id, 'cpu')
  await vi.waitFor(() => expect(startServer).toHaveBeenCalledTimes(2))
  webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
  expect(await library.runtimeStatus()).toMatchObject({ phase: 'loading' })
  webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  expect(await retry).toEqual({ phase: 'idle' })
  expect(unwatch).toHaveBeenCalledTimes(2)
})

test.each(['renderer loss', 'RAM pressure', 'engine exit', 'quit'])('cleans up the active model on %s', async cause => {
  const { library, server, closed, stop, webContents, watchMemory, unwatch } = runtimeFixture()
  const { models: [{ id }] } = await library.add('standard')
  await library.load(id, 'cpu')
  server.stop.mockResolvedValue(undefined)
  let quitting
  if (cause === 'renderer loss') webContents.emit('render-process-gone')
  if (cause === 'RAM pressure') watchMemory.mock.calls[0][0]()
  if (cause === 'quit') quitting = stop()
  if (cause !== 'engine exit') {
    await vi.waitFor(() => expect(server.stop).toHaveBeenCalledOnce())
    if (!quitting) expect(await library.runtimeStatus()).toMatchObject({ phase: 'unloading' })
    expect(unwatch).not.toHaveBeenCalled()
  }
  closed.resolve()
  await vi.waitFor(() => expect(unwatch).toHaveBeenCalledOnce())
  const result = await (quitting ?? library.runtimeStatus())
  expect(result.phase).toBe('idle')
  if (cause === 'RAM pressure' || cause === 'engine exit') expect(result.error).toBeTruthy()
  else expect(result.error).toBeUndefined()
})

test.each([
  ['standard', 'llama-cpp', false, 'Answer directly and concisely'],
  ['uncensored', 'llama-cpp-uncensored', true, 'Answer Coding questions'],
])('checks the ready %s model and sends workspace instructions and verified history', async (category, connection, coding, guidance) => {
  const { runtime, library, file, server, index } = runtimeFixture()
  const { models: [{ id }] } = await library.add(category)
  const history = [{ role: 'user', content: 'prior' }, { role: 'assistant', content: 'answer' }]
  const input = { connection, model: id, prompt: 'next', history, signal: new AbortController().signal, onDelta: vi.fn(), coding }
  server.chat = vi.fn(async ({ onDelta }) => {
    onDelta('Hello')
    return { reply: 'Hello', outputTokens: 1 }
  })
  expect(await runtime.chat(input)).toHaveProperty('error')
  await runtime.load(id, 'cpu')
  expect(await runtime.chat({ ...input, model: crypto.randomUUID() })).toHaveProperty('error')
  expect(await runtime.chat({ ...input, connection: 'ollama' })).toHaveProperty('error')
  expect(server.chat).not.toHaveBeenCalled()
  expect(await runtime.chat(input)).toEqual({ reply: 'Hello', outputTokens: 1 })
  expect(input.onDelta).toHaveBeenCalledWith('Hello')
  const [{ messages }] = server.chat.mock.calls[0]
  expect(messages[0].content).toContain(guidance)
  expect(messages[0].content).toContain(JSON.stringify({ connection, model: 'Tiny Llama' }))
  expect(messages.slice(1)).toEqual([...history, { role: 'user', content: 'next' }])
  const saved = JSON.parse(readFileSync(index, 'utf8'))
  writeFileSync(index, JSON.stringify({ ...saved, models: [{ ...saved.models[0], sha256: '0'.repeat(64) }] }))
  expect(await runtime.chat(input)).toHaveProperty('error')
  writeFileSync(index, JSON.stringify({ ...saved, models: [{ ...saved.models[0], category: coding ? 'standard' : 'uncensored' }] }))
  expect(await runtime.chat(input)).toHaveProperty('error')
  writeFileSync(index, JSON.stringify(saved))
  writeFileSync(file, 'changed')
  expect(await runtime.chat(input)).toHaveProperty('error')
  expect(server.chat).toHaveBeenCalledOnce()
  await runtime.unload()
})

test('reserves one generation slot and ignores replies from an unloaded model', async () => {
  const { runtime, library, server } = runtimeFixture()
  const { models: [{ id }] } = await library.add('standard')
  const pending = Promise.withResolvers()
  server.chat = vi.fn(() => pending.promise)
  const input = {
    connection: 'llama-cpp', model: id, prompt: 'next', history: [],
    signal: new AbortController().signal, onDelta: vi.fn(), coding: false,
  }
  await runtime.load(id, 'cpu')
  const first = runtime.chat(input)
  expect(await runtime.chat(input)).toHaveProperty('error', expect.stringMatching(/Wait/))
  await vi.waitFor(() => expect(server.chat).toHaveBeenCalledOnce())
  await runtime.unload()
  server.chat.mock.calls[0][0].onDelta('late')
  pending.resolve({ reply: 'late' })
  expect(await first).toHaveProperty('error')
  expect(input.onDelta).not.toHaveBeenCalled()
})
