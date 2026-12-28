import { createHash } from 'node:crypto'
import { linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { chatCatalog } from '../electron/local-models/chat-catalog.cjs'
import { createChatManager } from '../electron/local-models/chat-manager.cjs'
import { readLibrary, saveLibrary } from '../electron/local-models/library.cjs'
import { ggufFixture } from './gguf-fixture'

const signal = new AbortController().signal
const downloads = createRequire(import.meta.url)('../electron/local-models/image-download.cjs')

async function finish(manager) {
  await vi.waitFor(() => expect(manager.isBusy()).toBe(false))
  return manager.status(true)
}

async function fixture(base = 'all') {
  const root = mkdtempSync(join(tmpdir(), 'Redstein vision test '))
  const profile = join(root, 'profile')
  const directory = join(root, 'chat-models')
  const folder = join(directory, 'vision')
  const payloads = new Map()
  function mockFile(entry, data) {
    payloads.set(entry.url, data)
    return { ...entry, bytes: data.length, sha256: createHash('sha256').update(data).digest('hex') }
  }
  const catalog = Object.fromEntries(Object.entries(chatCatalog).map(([key, entry]) => {
    const model = mockFile(entry, ggufFixture({ name: entry.name }))
    model.projector = mockFile(entry.projector, ggufFixture({ architecture: 'clip', name: key }))
    return [key, model]
  }))
  const fetch = vi.fn(async url => {
    const data = payloads.get(String(url))
    if (!data) throw new Error('Unknown download')
    return new Response(data)
  })
  vi.stubGlobal('fetch', fetch)
  const open = () => createChatManager({ directory, profile, catalog })
  const manager = open()
  onTestFinished(async () => {
    await manager.stop()
    vi.restoreAllMocks()
    rmSync(root, { recursive: true, force: true })
  })
  if (base) {
    await manager.install(base)
    await vi.waitFor(() => expect(manager.isBusy()).toBe(false))
    fetch.mockClear()
  }
  const file = key => join(folder, catalog[key].projector.filename)
  const data = key => payloads.get(catalog[key].projector.url)
  return { root, directory, profile, folder, file, data, manager, fetch, open }
}

test.each([
  ['standard', 175115616, 'cb018338a7538a9814d994bfe54644c71eb7ed54e31eae2f721e45fd3c260da7'],
  ['uncensored', 921704448, '05f662501f8bd45607b079723a3e238a4e888fd085a10a53f4057a0e250f6934'],
])('installs only the pinned %s companion and preserves chat IDs and files', async (key, bytes, sha256) => {
  const { directory, profile, manager, fetch, folder, file, data, open } = await fixture()
  const model = chatCatalog[key]
  const entry = model.projector
  expect(entry).toMatchObject({ bytes, sha256, url: new URL(entry.filename, model.url).href })
  expect(entry.filename).toMatch(/^mmproj-[\w.-]+\.gguf$/)
  expect(readdirSync(directory)).not.toContain('vision')
  const before = await readLibrary(profile)
  expect(await manager.status()).not.toHaveProperty('projectors')
  expect((await manager.status(true)).projectors[key].state).toBe('missing')
  expect(fetch).not.toHaveBeenCalled()
  expect((await manager.installProjector(key)).active).toMatchObject({ target: key, projector: 'install' })
  expect((await finish(manager)).projectors[key]).toEqual({
    bytes: data(key).length, filename: entry.filename, state: 'verified',
  })
  expect(fetch).toHaveBeenCalledExactlyOnceWith(new URL(entry.url), expect.objectContaining({ credentials: 'omit' }))
  expect(readdirSync(folder)).toEqual([entry.filename])
  expect(readFileSync(file(key))).toEqual(data(key))
  expect(await readLibrary(profile)).toEqual(before)
  const next = open()
  await next.installProjector(key)
  expect((await finish(next)).error).toBeUndefined()
  expect(fetch).toHaveBeenCalledOnce()
})

test('settings share checks by stamp, restart and Verify rehash, and startup skips projectors', async () => {
  const { manager, folder, file, data, fetch, open } = await fixture('standard')
  mkdirSync(folder)
  writeFileSync(file('standard'), data('standard'))
  const verify = vi.spyOn(downloads, 'verifyFile')
  await manager.status()
  expect(verify).not.toHaveBeenCalled()
  await Promise.all([manager.status(true), manager.status(true)])
  expect((await manager.status(true)).projectors.standard.state).toBe('verified')
  expect(verify).toHaveBeenCalledOnce()
  const next = open()
  expect((await next.status(true)).projectors.standard.state).toBe('verified')
  expect(verify).toHaveBeenCalledTimes(2)
  await next.verifyProjector('standard')
  expect((await finish(next)).projectors.standard.state).toBe('verified')
  expect(verify).toHaveBeenCalledTimes(3)
  const changed = Buffer.alloc(data('standard').length)
  writeFileSync(file('standard'), changed)
  expect((await next.status(true)).projectors.standard.state).toBe('invalid')
  await next.installProjector('standard')
  expect((await finish(next)).error).toMatch(/unchanged/)
  expect(readFileSync(file('standard'))).toEqual(changed)
  rmSync(file('standard'))
  await next.verifyProjector('standard')
  expect((await finish(next)).projectors.standard.state).toBe('missing')
  expect(fetch).not.toHaveBeenCalled()
})

test('refuses a file replaced during a successful digest check', async () => {
  const { manager, folder, file, data } = await fixture()
  mkdirSync(folder)
  const name = file('standard')
  writeFileSync(name, data('standard'))
  const verifyFile = downloads.verifyFile
  vi.spyOn(downloads, 'verifyFile').mockImplementationOnce(async (...args) => {
    const valid = await verifyFile(...args)
    rmSync(name)
    writeFileSync(name, Buffer.alloc(data('standard').length))
    return valid
  })
  await manager.verifyProjector('standard')
  const status = await finish(manager)
  expect(status.error).toMatch(/verification/)
  expect(status.projectors.standard.state).toBe('invalid')
})

test('an earlier settings read cannot replace a finished install with stale status', async () => {
  const { manager, folder, file, data } = await fixture()
  mkdirSync(folder)
  writeFileSync(file('uncensored'), data('uncensored'))
  const slowCheck = Promise.withResolvers()
  const verify = vi.spyOn(downloads, 'verifyFile').mockReturnValueOnce(slowCheck.promise)
  const initial = manager.status(true)
  try {
    await vi.waitFor(() => expect(verify).toHaveBeenCalledOnce())
    await manager.installProjector('standard')
    await vi.waitFor(() => expect(manager.isBusy()).toBe(false))
  } finally {
    slowCheck.resolve(true)
  }
  expect((await initial).projectors.standard.state).toBe('verified')
})

test('cancel interrupts an offline check without removing the existing file', async () => {
  const { manager, folder, file, data, fetch } = await fixture()
  mkdirSync(folder)
  writeFileSync(file('standard'), data('standard'))
  const verify = vi.spyOn(downloads, 'verifyFile').mockImplementationOnce((entry, source, signal) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))))
  await manager.verifyProjector('standard')
  await vi.waitFor(() => expect(verify).toHaveBeenCalledOnce())
  expect((await manager.status(true)).active).toMatchObject({ projector: 'verify', phase: expect.stringMatching(/Verifying/) })
  await manager.cancel()
  const status = await finish(manager)
  expect(status.error).toBeUndefined()
  expect(status.projectors.standard.state).toBe('verified')
  expect(fetch).not.toHaveBeenCalled()
})

test('requires an exact available base for installation, but can verify a projector separately', async () => {
  const { manager, fetch, folder, file, data, profile } = await fixture('standard')
  const [row] = await readLibrary(profile)
  await manager.installProjector('all')
  await manager.verifyProjector('../invalid')
  expect(manager.isBusy()).toBe(false)
  await manager.installProjector('uncensored')
  expect((await finish(manager)).error).toMatch(/Install or relink/)
  for (const change of [{ sha256: '0'.repeat(64) }, { size: 1 }, { category: 'uncensored' }]) {
    await saveLibrary(profile, [{ ...row, ...change }], signal)
    await manager.installProjector('standard')
    expect((await finish(manager)).error).toMatch(/Install or relink/)
  }
  await saveLibrary(profile, [row], signal)
  rmSync(row.path)
  await manager.installProjector('standard')
  expect((await finish(manager)).error).toMatch(/Install or relink/)
  mkdirSync(folder)
  writeFileSync(file('standard'), data('standard'))
  await manager.verifyProjector('standard')
  expect((await finish(manager)).projectors.standard.state).toBe('verified')
  expect(fetch).not.toHaveBeenCalled()
})

test('bad bytes and incomplete downloads leave no partial files and permit retry', async () => {
  const { manager, fetch, folder, data } = await fixture()
  for (const body of [Buffer.alloc(data('standard').length), Buffer.from('truncated')]) {
    fetch.mockResolvedValueOnce(new Response(body))
    await manager.installProjector('standard')
    expect((await finish(manager)).error).toMatch(/verification/)
    expect(readdirSync(folder)).toEqual([])
  }
  await manager.installProjector('standard')
  expect((await finish(manager)).projectors.standard.state).toBe('verified')
})

test('disk and model checks prevent publishing an incomplete installation', async () => {
  const { manager, fetch, profile, folder, data } = await fixture()
  const [base] = await readLibrary(profile)
  const fs = createRequire(import.meta.url)('node:fs/promises')
  vi.spyOn(fs, 'statfs').mockResolvedValueOnce({ bsize: 1024, bavail: 0 })
  await manager.installProjector('standard')
  expect((await finish(manager)).error).toMatch(/disk space/)
  expect(fetch).not.toHaveBeenCalled()
  fetch.mockImplementationOnce(async () => {
    rmSync(base.path)
    return new Response(data('standard'))
  })
  await manager.installProjector('standard')
  expect((await finish(manager)).error).toMatch(/model changed/)
  expect(readdirSync(folder)).toEqual([])
})

test('cancel and quit stop the shared queue without touching the chat library', async () => {
  const { manager, fetch, profile, folder } = await fixture()
  const before = await readLibrary(profile)
  fetch.mockImplementation((url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason))
  }))
  for (const action of ['cancel', 'stop']) {
    await manager.installProjector('standard')
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce())
    expect((await manager.install('all')).active).toMatchObject({ target: 'standard', projector: 'install' })
    expect((await manager.verifyProjector('uncensored')).active.phase).toMatch(/Downloading/)
    await manager[action]()
    expect(manager.isBusy()).toBe(false)
    expect(readdirSync(folder)).toEqual([])
    expect(await readLibrary(profile)).toEqual(before)
    fetch.mockClear()
  }
  expect((await manager.installProjector('standard')).active).toBeUndefined()
  expect(fetch).not.toHaveBeenCalled()
})

test.each(['junction', 'hardlink'])('refuses a redirected %s before network access', async kind => {
  const { manager, fetch, root, folder, file, data } = await fixture()
  const other = join(root, 'other')
  if (kind === 'junction') {
    mkdirSync(other)
    symlinkSync(other, folder, 'junction')
  } else {
    mkdirSync(folder)
    writeFileSync(other, data('standard'))
    linkSync(other, file('standard'))
  }
  await manager.installProjector('standard')
  expect((await finish(manager)).projectors.standard.state).toBe('invalid')
  expect(fetch).not.toHaveBeenCalled()
})
