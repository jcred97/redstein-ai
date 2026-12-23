import { EventEmitter } from 'node:events'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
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
  writeFileSync(file, ggufFixture())
  const dialog = { showOpenDialog: vi.fn().mockResolvedValue({ canceled: false, filePaths: [file] }) }
  const select = path => dialog.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [path] })
  function open() {
    const handlers = new Map()
    const ipcMain = { handle: (name, handler) => handlers.set(name, handler) }
    const webContents = Object.assign(new EventEmitter(), { mainFrame: {} })
    const event = { sender: webContents, senderFrame: webContents.mainFrame }
    const window = { webContents, isDestroyed: () => false }
    registerLocalModelHandlers({ ipcMain, window, dialog, directory })
    const ipcRenderer = { invoke: async (channel, ...args) => handlers.get(channel)(event, ...args) }
    const bridge = {}
    const contextBridge = { exposeInMainWorld: (name, value) => { bridge[name] = value } }
    runInNewContext(readFileSync('electron/preload.cjs', 'utf8'), { require: () => ({ ipcRenderer, contextBridge }) })
    return { library: bridge.localModelLibrary, handlers, event, webContents }
  }
  return { ...open(), directory, file, index, dialog, select, open }
}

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
