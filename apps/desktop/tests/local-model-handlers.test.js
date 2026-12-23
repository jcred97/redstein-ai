import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { expect, onTestFinished, test, vi } from 'vitest'
import { registerLocalModelHandlers } from '../electron/ipc/local-model-handlers.cjs'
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
  function open() {
    const handlers = new Map()
    const ipcMain = { handle: (name, handler) => handlers.set(name, handler) }
    const webContents = Object.assign(new EventEmitter(), { mainFrame: {} })
    const event = { sender: webContents, senderFrame: webContents.mainFrame }
    const window = { webContents, isDestroyed: () => false }
    registerLocalModelHandlers({ ipcMain, window, dialog, directory, ollamaRoot })
    const ipcRenderer = { invoke: async (channel, ...args) => handlers.get(channel)(event, ...args) }
    const bridge = {}
    const contextBridge = { exposeInMainWorld: (name, value) => { bridge[name] = value } }
    runInNewContext(readFileSync('electron/preload.cjs', 'utf8'), { require: () => ({ ipcRenderer, contextBridge }) })
    return { library: bridge.localModelLibrary, handlers, event, webContents }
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
    ...candidates[0], id: expect.any(String), category: 'uncensored', status: 'available', fileName: 'Ollama model file',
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
  const relinked = { ...models[0], fileName: 'tiny.gguf' }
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
  webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  finish({ canceled: false, filePaths: [file] })
  expect(await pending).toEqual({ cancelled: true })
  expect(await library.list()).toEqual({ models: [] })
})
