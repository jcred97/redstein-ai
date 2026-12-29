import { createHash, randomUUID } from 'node:crypto'
import { linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { chatCatalog } from '../electron/local-models/chat-catalog.cjs'
import { createChatManager } from '../electron/local-models/chat-manager.cjs'
import { inspectModel, readLibrary, saveLibrary } from '../electron/local-models/library.cjs'
import { ggufFixture } from './gguf-fixture'

const signal = new AbortController().signal
const downloads = createRequire(import.meta.url)('../electron/local-models/image-download.cjs')

async function finish(manager) {
  await vi.waitFor(() => expect(manager.isBusy()).toBe(false))
  return manager.status()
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
  const catalog = Object.fromEntries(['standard', 'uncensored'].map(key => {
    const entry = chatCatalog[key]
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
  const modelData = key => payloads.get(catalog[key].url)
  if (base !== 'none') {
    mkdirSync(directory)
    const models = []
    for (const id of base === 'all' ? Object.keys(catalog) : [base]) {
      const path = join(directory, catalog[id].filename)
      writeFileSync(path, modelData(id))
      models.push({ ...await inspectModel(path, signal), id: randomUUID(), category: catalog[id].category })
    }
    await saveLibrary(profile, models, signal)
  }
  const file = key => join(folder, catalog[key].projector.filename)
  const data = key => payloads.get(catalog[key].projector.url)
  return { root, directory, profile, folder, file, data, modelData, manager, fetch, open }
}

test.each([
  ['standard', 175115616, 'cb018338a7538a9814d994bfe54644c71eb7ed54e31eae2f721e45fd3c260da7'],
  ['uncensored', 921704448, '05f662501f8bd45607b079723a3e238a4e888fd085a10a53f4057a0e250f6934'],
])('upgrades an existing %s registration by downloading only the pinned projector', async (key, bytes, sha256) => {
  const { directory, profile, manager, fetch, folder, file, data, open } = await fixture()
  const model = chatCatalog[key]
  const entry = model.projector
  expect(entry).toMatchObject({ bytes, sha256, url: new URL(entry.filename, model.url).href })
  expect(entry.filename).toMatch(/^mmproj-[\w.-]+\.gguf$/)
  expect(readdirSync(directory)).not.toContain('vision')
  const before = await readLibrary(profile)
  expect(manager.installProjector).toBeUndefined()
  const initial = await manager.status()
  expect(initial.registered[key]).toBe(true)
  expect(initial.installed[key]).toBe(false)
  expect(initial.downloadBytes[key]).toBe(data(key).length)
  expect(initial.projectors[key].state).toBe('missing')
  expect(fetch).not.toHaveBeenCalled()
  const { active } = await manager.install(key)
  expect(active.target).toBe(key)
  expect(active.projector).toBeUndefined()
  const complete = await finish(manager)
  expect(complete.installed[key]).toBe(true)
  expect(complete.downloadBytes[key]).toBe(0)
  expect(complete.projectors[key]).toEqual({
    bytes: data(key).length, filename: entry.filename, state: 'verified',
  })
  expect(fetch).toHaveBeenCalledExactlyOnceWith(new URL(entry.url), expect.objectContaining({ credentials: 'omit' }))
  expect(readdirSync(folder)).toEqual([entry.filename])
  expect(readFileSync(file(key))).toEqual(data(key))
  expect(await readLibrary(profile)).toEqual(before)
  const next = open()
  await next.install(key)
  expect((await finish(next)).error).toBeUndefined()
  expect(fetch).toHaveBeenCalledOnce()
})

test('status shares checks by stamp, restart and Verify rehash, and changed projectors invalidate the pair', async () => {
  const { manager, folder, file, data, fetch, open } = await fixture('standard')
  mkdirSync(folder)
  writeFileSync(file('standard'), data('standard'))
  const verify = vi.spyOn(downloads, 'verifyFile')
  await Promise.all([manager.status(), manager.status()])
  expect((await manager.status()).installed.standard).toBe(true)
  expect(verify).toHaveBeenCalledOnce()
  const next = open()
  expect((await next.status()).projectors.standard.state).toBe('verified')
  expect(verify).toHaveBeenCalledTimes(2)
  await next.verifyProjector('standard')
  expect((await finish(next)).projectors.standard.state).toBe('verified')
  expect(verify).toHaveBeenCalledTimes(3)
  const changed = Buffer.alloc(data('standard').length)
  writeFileSync(file('standard'), changed)
  const invalid = await next.status()
  expect(invalid.projectors.standard.state).toBe('invalid')
  expect(invalid.registered.standard).toBe(true)
  expect(invalid.installed.standard).toBe(false)
  await next.install('standard')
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
  const initial = manager.status()
  try {
    await vi.waitFor(() => expect(verify).toHaveBeenCalledOnce())
    await manager.install('standard')
    await vi.waitFor(() => expect(manager.isBusy()).toBe(false))
  } finally {
    slowCheck.resolve(true)
  }
  expect(await initial).toMatchObject({
    projectors: { standard: { state: 'verified' } }, installed: { standard: true }, downloadBytes: { standard: 0 },
  })
})

test('cancel interrupts an offline check without removing the existing file', async () => {
  const { manager, folder, file, data, fetch } = await fixture()
  mkdirSync(folder)
  writeFileSync(file('standard'), data('standard'))
  const verify = vi.spyOn(downloads, 'verifyFile').mockImplementationOnce((entry, source, signal) =>
    new Promise((_, reject) => signal.addEventListener('abort', () => reject(signal.reason))))
  await manager.verifyProjector('standard')
  await vi.waitFor(() => expect(verify).toHaveBeenCalledOnce())
  expect((await manager.status()).active).toMatchObject({ projector: 'verify', phase: expect.stringMatching(/Verifying/) })
  await manager.cancel()
  const status = await finish(manager)
  expect(status.error).toBeUndefined()
  expect(status.projectors.standard.state).toBe('verified')
  expect(fetch).not.toHaveBeenCalled()
})

test('refuses conflicting registrations but can verify a projector offline without its model', async () => {
  const { manager, fetch, folder, file, data, profile } = await fixture('standard')
  const [row] = await readLibrary(profile)
  await manager.verifyProjector('all')
  await manager.verifyProjector('../invalid')
  expect(manager.isBusy()).toBe(false)
  for (const change of [{ sha256: '0'.repeat(64) }, { size: 1 }, { category: 'uncensored' }]) {
    await saveLibrary(profile, [{ ...row, ...change }], signal)
    await manager.install('standard')
    expect(await finish(manager)).toMatchObject({
      registered: { standard: false }, installed: { standard: false }, error: expect.any(String),
    })
    expect(await readLibrary(profile)).toEqual([{ ...row, ...change }])
  }
  await saveLibrary(profile, [row], signal)
  rmSync(row.path)
  mkdirSync(folder)
  writeFileSync(file('standard'), data('standard'))
  await manager.verifyProjector('standard')
  expect(await finish(manager)).toMatchObject({
    registered: { standard: false }, installed: { standard: false }, projectors: { standard: { state: 'verified' } },
    downloadBytes: { standard: row.size },
  })
  expect(fetch).not.toHaveBeenCalled()
})

test('swapped projectors invalidate both pairs without modifying the files', async () => {
  const { manager, fetch, folder, file, data } = await fixture()
  mkdirSync(folder)
  writeFileSync(file('standard'), data('uncensored'))
  writeFileSync(file('uncensored'), data('standard'))
  await manager.install('all')
  expect(await finish(manager)).toMatchObject({
    registered: { standard: true, uncensored: true }, installed: { standard: false, uncensored: false },
    projectors: { standard: { state: 'invalid' }, uncensored: { state: 'invalid' } }, error: expect.any(String),
  })
  expect(readFileSync(file('standard'))).toEqual(data('uncensored'))
  expect(readFileSync(file('uncensored'))).toEqual(data('standard'))
  expect(fetch).not.toHaveBeenCalled()
})

test('failed projector downloads preserve the new model and retry only the missing file after restart', async () => {
  const { manager, fetch, profile, folder, data, modelData, open } = await fixture('none')
  const model = chatCatalog.standard
  const weights = modelData('standard')
  expect((await manager.status()).downloadBytes.standard).toBe(weights.length + data('standard').length)
  fetch.mockResolvedValueOnce(new Response(weights))
  let registered
  const responses = [
    new Response(null, { status: 503 }), new Response(Buffer.alloc(data('standard').length)), new Response('truncated'),
  ]
  for (const response of responses) {
    fetch.mockResolvedValueOnce(response)
    await manager.install('standard')
    expect(await finish(manager)).toMatchObject({
      registered: { standard: true }, installed: { standard: false },
      error: expect.stringMatching(response.ok ? /verification/ : /failed/),
      projectors: { standard: { state: 'missing' } }, downloadBytes: { standard: data('standard').length },
    })
    registered ??= await readLibrary(profile)
    expect(registered).toHaveLength(1)
    expect(await readLibrary(profile)).toEqual(registered)
    expect(readFileSync(registered[0].path)).toEqual(weights)
    expect(readdirSync(folder)).toEqual([])
  }
  const next = open()
  await next.install('standard')
  expect(await finish(next)).toMatchObject({ installed: { standard: true }, error: undefined })
  expect(await readLibrary(profile)).toEqual(registered)
  expect(fetch.mock.calls.map(([url]) => String(url))).toEqual([
    model.url, model.projector.url, model.projector.url, model.projector.url, model.projector.url,
  ])
})

test('disk and model checks prevent publishing an incomplete installation', async () => {
  const { manager, fetch, profile, folder, data } = await fixture('standard')
  const [base] = await readLibrary(profile)
  const fs = createRequire(import.meta.url)('node:fs/promises')
  vi.spyOn(fs, 'statfs').mockResolvedValueOnce({ bsize: 1024, bavail: 0 })
  await manager.install('standard')
  expect((await finish(manager)).error).toMatch(/disk space/)
  expect(fetch).not.toHaveBeenCalled()
  for (const change of ['registration', 'file']) {
    fetch.mockImplementationOnce(async () => {
      if (change === 'registration') await saveLibrary(profile, [{ ...base, id: randomUUID() }], signal)
      else rmSync(base.path)
      return new Response(data('standard'))
    })
    await manager.install('standard')
    expect((await finish(manager)).error).toMatch(/model changed/)
    expect(readdirSync(folder)).toEqual([])
  }
})

test('cancel and quit during projector download leave the new model available for text', async () => {
  const { manager, fetch, profile, folder, modelData } = await fixture('none')
  fetch.mockResolvedValueOnce(new Response(modelData('standard')))
  fetch.mockImplementation((url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason))
  }))
  let registered
  for (const action of ['cancel', 'stop']) {
    await manager.install('standard')
    await vi.waitFor(() => expect(String(fetch.mock.lastCall?.[0])).toBe(chatCatalog.standard.projector.url))
    registered ??= await readLibrary(profile)
    expect(registered).toHaveLength(1)
    const { active } = await manager.install('all')
    expect(active.target).toBe('standard')
    expect(active.projector).toBeUndefined()
    expect((await manager.verifyProjector('uncensored')).active.phase).toMatch(/Downloading/)
    await manager[action]()
    expect(manager.isBusy()).toBe(false)
    expect(readdirSync(folder)).toEqual([])
    expect(await readLibrary(profile)).toEqual(registered)
    expect(await manager.status()).toMatchObject({
      registered: { standard: true }, installed: { standard: false }, error: undefined,
    })
    fetch.mockClear()
  }
  expect((await manager.install('standard')).active).toBeUndefined()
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
  await manager.install('standard')
  expect(await finish(manager)).toMatchObject({
    projectors: { standard: { state: 'invalid' } }, installed: { standard: false }, registered: { standard: true },
  })
  expect(fetch).not.toHaveBeenCalled()
})
