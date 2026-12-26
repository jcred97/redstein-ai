import { afterEach, expect, test, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createImageManager } from '../electron/local-models/image-manager.cjs'
import { installLocation } from '../electron/local-models/model-paths.cjs'
import { registerImageManager } from '../electron/ipc/image-manager-handlers.cjs'
import { downloadVerified, verifyFile } from '../electron/local-models/image-download.cjs'
import { imageCatalog } from '../electron/local-models/image-catalog.cjs'

const folders = []
const catalog = Object.fromEntries(Object.entries(imageCatalog).map(([id, item]) =>
  [id, { ...item, bytes: id.length, sha256: createHash('sha256').update(id).digest('hex') }]))

function fixture() {
  const app = mkdtempSync(join(tmpdir(), 'Redstein install '))
  folders.push(app)
  const directory = installLocation(true, join(app, 'Redstein.exe'), 'ignored')
  const root = join(directory, 'ComfyUI_windows_portable')
  const checkpoints = join(root, 'ComfyUI', 'models', 'checkpoints')
  const externalRoot = join(app, 'previous')
  const requests = vi.fn(async url => {
    const id = Object.keys(catalog).find(key => catalog[key].url === String(url))
    if (!id) throw new Error('Unknown source')
    return new Response(id)
  })
  vi.stubGlobal('fetch', requests)
  const extractComfy = vi.fn(async (archive, destination) => {
    expect(destination.startsWith(directory)).toBe(true)
    expect(readFileSync(archive, 'utf8')).toBe('comfy')
    const portable = join(destination, 'ComfyUI_windows_portable')
    mkdirSync(join(portable, 'python_embeded'), { recursive: true })
    mkdirSync(join(portable, 'ComfyUI', 'models', 'checkpoints'), { recursive: true })
    writeFileSync(join(portable, 'python_embeded', 'python.exe'), 'fixture')
    writeFileSync(join(portable, 'ComfyUI', 'main.py'), 'fixture')
  })
  const reopen = () => createImageManager({ directory, externalRoot, catalog,
    transfer: { extractComfy, downloadVerified, verifyFile } })
  return { app, directory, root, checkpoints, externalRoot, requests, extractComfy, reopen, manager: reopen() }
}

afterEach(() => {
  vi.unstubAllGlobals()
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true })
})

async function finish(manager) {
  await vi.waitFor(() => expect(manager.status().active).toBeUndefined())
  return manager.status()
}

test('install all stages under the executable, verifies and persists without modifying manual configuration', async () => {
  const { app, directory, root, externalRoot, manager, requests, reopen, checkpoints } = fixture()
  expect(installLocation(false, 'ignored', app)).toBe(directory)
  expect(installLocation(true, join(app, 'Redstein.exe'), 'ignored', 'chat')).toBe(join(app, 'chat-models'))
  expect(installLocation(false, 'ignored', app, 'chat')).toBe(join(app, 'chat-models'))
  expect(manager.root).toBe(externalRoot)
  expect(requests).not.toHaveBeenCalled()
  expect(manager.install('all').active.target).toBe('all')
  expect(manager.install('sdxl').active.target).toBe('all')
  expect(await finish(manager)).toMatchObject({ installed: { comfy: true, sd15: true, sdxl: true }, restartRequired: true })
  expect(readdirSync(app)).toEqual(['image-models'])
  expect(readdirSync(directory)).toEqual(['ComfyUI_windows_portable'])
  expect(readFileSync(join(checkpoints, catalog.sdxl.filename), 'utf8')).toBe('sdxl')
  const next = reopen()
  expect(next.root).toBe(root)
  next.install('all')
  expect((await finish(next)).error).toBeUndefined()
  expect(requests).toHaveBeenCalledTimes(3)
})

test('individual model includes runtime once and leaves other files alone', async () => {
  const { manager, requests, checkpoints } = fixture()
  manager.install('sd15')
  expect((await finish(manager)).installed).toEqual({ comfy: true, sd15: true, sdxl: false })
  manager.install('sdxl')
  expect((await finish(manager)).installed.sdxl).toBe(true)
  expect(requests).toHaveBeenCalledTimes(3)
  const file = join(checkpoints, catalog.sd15.filename)
  writeFileSync(file, 'fake')
  manager.install('sd15')
  expect((await finish(manager)).error).toMatch(/unchanged/)
  expect(readFileSync(file, 'utf8')).toBe('fake')
})

test('bad hashes, oversized files and unexpected redirects block extraction and remove staging', async () => {
  const { manager, requests, extractComfy, directory } = fixture()
  for (const response of [new Response('wrong'), new Response('too long'),
    new Response(null, { status: 302, headers: { location: 'https://example.org/file' } })]) {
    requests.mockResolvedValueOnce(response)
    manager.install('all')
    expect((await finish(manager)).error).toBeTruthy()
    expect(readdirSync(directory)).toEqual([])
  }
  expect(requests).toHaveBeenCalledTimes(3)
  expect(extractComfy).not.toHaveBeenCalled()
})

test('cancel and quit await cleanup and quit blocks subsequent installs', async () => {
  const { manager, requests, directory } = fixture()
  requests.mockImplementation((url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason))
  }))
  for (const action of ['cancel', 'stop']) {
    manager.install('all')
    await vi.waitFor(() => expect(manager.status().active.phase).toMatch(/Downloading/))
    await manager[action]()
    expect(manager.status().active).toBeUndefined()
    expect(readdirSync(directory)).toEqual([])
  }
  expect(manager.install('all').active).toBeUndefined()
})

test('a redirected installation directory cannot receive files', async () => {
  const { app, manager, directory, requests } = fixture()
  const outside = join(app, 'other')
  mkdirSync(outside)
  symlinkSync(outside, directory, 'junction')
  manager.install('all')
  expect((await finish(manager)).error).toBeTruthy()
  expect(requests).not.toHaveBeenCalled()
  expect(readdirSync(outside)).toEqual([])
})

test('manager IPC accepts only its own top frame and known components', () => {
  const manager = { install: vi.fn(), cancel: vi.fn(), status: vi.fn() }
  const window = { webContents: { mainFrame: {} }, isDestroyed: () => false }
  const event = { sender: window.webContents, senderFrame: window.webContents.mainFrame }
  let invoke
  registerImageManager({ handle: (_, fn) => { invoke = fn } }, window, manager)
  expect(() => invoke({ ...event, senderFrame: {} }, 'install', 'all')).toThrow()
  expect(() => invoke({ ...event, sender: {} }, 'cancel')).toThrow()
  expect(() => invoke(event, 'install', '../invalid')).toThrow()
  invoke(event, 'install', 'sdxl')
  expect(manager.install).toHaveBeenCalledExactlyOnceWith('sdxl')
})
