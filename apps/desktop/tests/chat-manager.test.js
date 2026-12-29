import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { chatCatalog } from '../electron/local-models/chat-catalog.cjs'
import { createChatManager } from '../electron/local-models/chat-manager.cjs'
import { displayModel, inspectModel, readLibrary, saveLibrary } from '../electron/local-models/library.cjs'
import { installLocation } from '../electron/local-models/model-paths.cjs'
import { ggufFixture } from './gguf-fixture'

const signal = new AbortController().signal
const hash = data => createHash('sha256').update(data).digest('hex')

function fixture({ standard = ggufFixture(), extraModel } = {}) {
  const app = mkdtempSync(join(tmpdir(), 'Redstein chat install '))
  const profile = join(app, 'profile')
  const directory = installLocation(true, join(app, 'Redstein.exe'), 'ignored', 'chat')
  const data = { standard, uncensored: ggufFixture({ name: 'Other model', architecture: 'qwen35' }) }
  const payloads = new Map()
  function source(entry, bytes) {
    payloads.set(entry.url, bytes)
    return { ...entry, bytes: bytes.length, sha256: hash(bytes) }
  }
  const catalog = Object.fromEntries(Object.keys(data).map(id => {
    const entry = chatCatalog[id]
    const projector = source(entry.projector, ggufFixture({ name: id, architecture: 'clip' }))
    return [id, { ...source(entry, data[id]), projector }]
  }))
  if (extraModel) {
    catalog.compact = source({
      name: 'Compact', modelName: 'Compact 1B', category: 'standard',
      filename: 'compact.gguf', url: 'https://huggingface.co/example/compact.gguf',
    }, ggufFixture({ name: 'Compact' }))
    if (extraModel === 'vision') {
      catalog.compact.projector = source({
        name: 'Compact projector', filename: 'compact-vision.gguf', url: 'https://huggingface.co/example/compact-vision.gguf',
      }, ggufFixture({ name: 'Compact projector', architecture: 'clip' }))
    }
  }
  const requests = vi.fn(async url => {
    const payload = payloads.get(String(url))
    if (!payload) throw new Error('Unexpected request')
    return new Response(payload)
  })
  vi.stubGlobal('fetch', requests)
  onTestFinished(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    rmSync(app, { recursive: true, force: true })
  })
  const runtime = { status: vi.fn(() => ({ phase: 'idle' })) }
  const open = () => createChatManager({ directory, profile, runtime, catalog })
  const file = join(directory, catalog.standard.filename)
  return { app, directory, profile, catalog, data, payloads, file, requests, runtime, open, manager: open() }
}

async function finish(manager) {
  await vi.waitFor(() => expect(manager.isBusy()).toBe(false))
  return manager.status()
}

test('installs both pairs under Redstein and registers only the two chat models', async () => {
  const { app, directory, profile, catalog, requests, manager, open } = fixture()
  const entries = Object.values(catalog)
  expect(directory).toBe(join(app, 'chat-models'))
  expect(installLocation(false, 'ignored', app, 'chat')).toBe(directory)
  expect(await manager.status()).toMatchObject({
    registered: { standard: false, uncensored: false }, installed: { standard: false, uncensored: false },
    downloadBytes: {
      standard: catalog.standard.bytes + catalog.standard.projector.bytes,
      uncensored: catalog.uncensored.bytes + catalog.uncensored.projector.bytes,
    },
  })
  expect(requests).not.toHaveBeenCalled()
  const install = manager.install('all')
  expect(manager.isBusy()).toBe(true)
  expect((await install).active.target).toBe('all')
  expect(await finish(manager)).toMatchObject({
    registered: { standard: true, uncensored: true }, installed: { standard: true, uncensored: true },
    downloadBytes: { standard: 0, uncensored: 0 }, error: undefined,
  })
  expect(requests.mock.calls.map(([url]) => url.href)).toEqual(entries.flatMap(row => [row.url, row.projector.url]))
  expect(readdirSync(directory).sort()).toEqual([...entries.map(row => row.filename), 'vision'].sort())
  expect(readdirSync(join(directory, 'vision')).sort()).toEqual(entries.map(row => row.projector.filename).sort())
  expect(readdirSync(profile)).toEqual(['local-models.json'])
  const models = await readLibrary(profile)
  expect(models).toHaveLength(2)
  for (const row of models) {
    const entry = catalog[row.category]
    expect(row).toMatchObject({ name: entry.name, path: join(directory, entry.filename), sha256: entry.sha256 })
    expect((await displayModel(row)).status).toBe('available')
  }
  const next = open()
  await next.install('all')
  expect((await finish(next)).error).toBeUndefined()
  expect(await readLibrary(profile)).toEqual(models)
  expect(requests).toHaveBeenCalledTimes(4)
})

test('installs just the selected models in one category and repairs a text-only model under its saved ID', async () => {
  const { manager, catalog, profile, requests, open } = fixture({ extraModel: 'text' })
  const initial = await manager.status()
  expect(initial.choices).toEqual([
    { id: 'standard', category: 'standard', name: catalog.standard.name, label: catalog.standard.setupName, isDefault: true },
    { id: 'uncensored', category: 'uncensored', name: catalog.uncensored.name, label: catalog.uncensored.modelName, isDefault: true },
    { id: 'compact', category: 'standard', name: 'Compact', label: 'Compact 1B', isDefault: false },
  ])
  expect(initial.projectors).not.toHaveProperty('compact')
  expect(initial.downloadBytes.compact).toBe(catalog.compact.bytes)
  expect((await manager.verifyProjector('compact')).active).toBeUndefined()
  const selected = ['standard', 'compact']
  expect((await manager.install(selected)).active.target).toEqual(selected)
  const complete = await finish(manager)
  expect(complete.installed).toEqual({ standard: true, uncensored: false, compact: true })
  expect(complete.downloadBytes.compact).toBe(0)
  expect(requests.mock.calls.map(([url]) => url.href)).toEqual([
    catalog.standard.url, catalog.standard.projector.url, catalog.compact.url,
  ])
  const [first, compact] = await readLibrary(profile)
  expect(compact).toMatchObject({ name: 'Compact', category: 'standard' })
  expect(compact.id).not.toBe(first.id)
  rmSync(compact.path)
  requests.mockClear()
  const next = open()
  expect((await next.status()).installed).toMatchObject({ standard: true, compact: false })
  await next.install('compact')
  expect((await finish(next)).installed.compact).toBe(true)
  expect(requests).toHaveBeenCalledExactlyOnceWith(new URL(catalog.compact.url), expect.anything())
  expect(await readLibrary(profile)).toEqual([first, expect.objectContaining({ id: compact.id, name: compact.name })])
})

test('legacy all installs only defaults and a second vision model verifies its own projector', async () => {
  const { manager, catalog, profile, requests } = fixture({ extraModel: 'vision' })
  await manager.install('all')
  expect((await finish(manager)).installed).toEqual({ standard: true, uncensored: true, compact: false })
  expect(requests).toHaveBeenCalledTimes(4)
  requests.mockClear()
  await manager.install('compact')
  expect((await finish(manager)).installed.compact).toBe(true)
  expect(requests.mock.calls.map(([url]) => url.href)).toEqual([catalog.compact.url, catalog.compact.projector.url])
  expect((await readLibrary(profile)).at(-1)).toMatchObject({ category: 'standard', sha256: catalog.compact.sha256 })
  await manager.verifyProjector('compact')
  expect((await finish(manager)).projectors.compact.state).toBe('verified')
})

test('rejects empty, duplicate and unknown selections before installing any model', async () => {
  const { manager, profile, requests } = fixture({ extraModel: 'text' })
  for (const target of [[], ['standard', 'standard'], ['compact', 'all'], ['standard', '../bad'], ['constructor'], [null]]) {
    expect((await manager.install(target)).active).toBeUndefined()
  }
  expect(requests).not.toHaveBeenCalled()
  expect(await readLibrary(profile)).toEqual([])
})

test.each(['standard', 'all'])('checks space for every missing part of %s before downloading', async target => {
  const { manager, catalog, requests, profile, directory } = fixture()
  const entries = target === 'all' ? Object.values(catalog) : [catalog[target]]
  const bytes = entries.reduce((total, row) => total + row.bytes + row.projector.bytes, 0)
  const fs = createRequire(import.meta.url)('node:fs/promises')
  vi.spyOn(fs, 'statfs').mockResolvedValueOnce({ bsize: 1, bavail: bytes - 1 })
  await manager.install(target)
  expect((await finish(manager)).error).toMatch(/disk space/)
  expect(requests).not.toHaveBeenCalled()
  expect(await readLibrary(profile)).toEqual([])
  expect(readdirSync(directory)).toEqual([])
})

test('refuses a projector location already reserved by a missing library model', async () => {
  const { manager, catalog, requests, profile, directory, data } = fixture()
  const folder = join(directory, 'vision')
  const path = join(folder, catalog.standard.projector.filename)
  mkdirSync(folder, { recursive: true })
  writeFileSync(path, data.uncensored)
  const row = { ...await inspectModel(path, signal), id: randomUUID(), category: 'uncensored' }
  await saveLibrary(profile, [row], signal)
  rmSync(path)
  await manager.install('standard')
  expect((await finish(manager)).error).toMatch(/unchanged/)
  expect(requests).not.toHaveBeenCalled()
  expect(await readLibrary(profile)).toEqual([row])
  expect(readdirSync(folder)).toEqual([])
})

test('keeps a conflicting file that appears while the matching projector downloads', async () => {
  const { manager, catalog, requests, profile, directory, payloads, data } = fixture()
  const projector = catalog.standard.projector
  const folder = join(directory, 'vision')
  const path = join(folder, projector.filename)
  requests.mockResolvedValueOnce(new Response(data.standard)).mockImplementationOnce(async () => {
    writeFileSync(path, 'conflict')
    return new Response(payloads.get(projector.url))
  })
  await manager.install('standard')
  expect(await finish(manager)).toMatchObject({
    registered: { standard: true }, installed: { standard: false }, error: expect.stringMatching(/unchanged/),
  })
  expect(await readLibrary(profile)).toHaveLength(1)
  expect(readdirSync(folder)).toEqual([projector.filename])
  expect(readFileSync(path, 'utf8')).toBe('conflict')
})

test('installs Gemma under a new ID when a previous Standard model is registered', async () => {
  const { app, manager, profile, requests } = fixture({ standard: ggufFixture({ name: 'Gemma 4 12B', architecture: 'gemma4' }) })
  const previous = join(app, 'previous.gguf')
  writeFileSync(previous, ggufFixture())
  const old = { ...await inspectModel(previous, signal), id: randomUUID(), name: 'Redstein Standard', category: 'standard' }
  await saveLibrary(profile, [old], signal)
  expect((await manager.status()).installed.standard).toBe(false)
  await manager.install('standard')
  expect((await finish(manager)).installed.standard).toBe(true)
  const [original, gemma] = await readLibrary(profile)
  expect(original).toEqual(old)
  expect((await displayModel(original)).redsteinStandard).toBeUndefined()
  expect(gemma).toMatchObject({ architecture: 'gemma4', category: 'standard', name: 'Redstein Standard' })
  expect(gemma.id).not.toBe(old.id)
  expect(requests).toHaveBeenCalledWith(expect.objectContaining({
    hostname: 'huggingface.co',
    pathname: expect.stringMatching(/^\/google\/gemma-4-12B-it-qat-q4_0-gguf\/resolve\/[a-f0-9]{40}\/gemma-4-12b-it-qat-q4_0\.gguf$/),
  }), expect.anything())
})

test('reuses a valid external model and repairs a missing one without changing its identity', async () => {
  const { app, profile, catalog, data, manager, requests, runtime, file } = fixture()
  const manual = join(app, 'manual.gguf')
  writeFileSync(manual, data.standard)
  const row = { ...await inspectModel(manual, signal), id: randomUUID(), name: 'My model', category: 'standard' }
  await saveLibrary(profile, [row], signal)
  await manager.install('standard')
  expect((await finish(manager)).installed.standard).toBe(true)
  expect(await readLibrary(profile)).toEqual([row])
  expect(requests).toHaveBeenCalledExactlyOnceWith(new URL(catalog.standard.projector.url), expect.anything())
  requests.mockClear()
  rmSync(manual)
  runtime.status.mockReturnValueOnce({ phase: 'ready', id: row.id })
  await manager.install('standard')
  expect((await finish(manager)).error).toMatch(/Unload/)
  expect(requests).not.toHaveBeenCalled()
  await manager.install('standard')
  expect((await finish(manager)).installed.standard).toBe(true)
  expect((await readLibrary(profile))[0]).toMatchObject({ path: file, id: row.id, name: row.name })
  expect(requests).toHaveBeenCalledExactlyOnceWith(new URL(catalog.standard.url), expect.anything())
})

test('rechecks unregistered files and refuses conflicting files, category changes and modified weights', async () => {
  const { directory, profile, catalog, data, file, manager, requests } = fixture()
  mkdirSync(directory)
  writeFileSync(file, Buffer.alloc(data.standard.length))
  await manager.install('standard')
  expect((await finish(manager)).error).toMatch(/unchanged/)
  expect(readFileSync(file).equals(Buffer.alloc(data.standard.length))).toBe(true)
  expect(requests).not.toHaveBeenCalled()
  writeFileSync(file, data.standard)
  await manager.install('standard')
  expect((await finish(manager)).installed.standard).toBe(true)
  expect(requests).toHaveBeenCalledExactlyOnceWith(new URL(catalog.standard.projector.url), expect.anything())
  requests.mockClear()
  const [row] = await readLibrary(profile)
  await saveLibrary(profile, [{ ...row, category: 'uncensored' }], signal)
  await manager.install('standard')
  expect((await finish(manager)).error).toMatch(/category/)
  expect((await readLibrary(profile))[0].category).toBe('uncensored')
  await saveLibrary(profile, [row], signal)
  writeFileSync(file, 'changed')
  await manager.install('standard')
  expect((await finish(manager)).installed.standard).toBe(false)
  expect(readFileSync(file, 'utf8')).toBe('changed')
  expect(requests).not.toHaveBeenCalled()
})

test.each(['digest', 'format'])('invalid %s leaves neither staging files nor library entries', async failure => {
  const { manager, directory, profile, requests, data } = fixture({ standard: failure === 'format' ? Buffer.from('invalid') : undefined })
  if (failure === 'digest') requests.mockResolvedValueOnce(new Response(Buffer.alloc(data.standard.length)))
  await manager.install('standard')
  expect((await finish(manager)).error).toMatch(/verification|GGUF/)
  expect(readdirSync(directory)).toEqual([])
  expect(await readLibrary(profile)).toEqual([])
})

test('retry after a second model failure keeps the verified first pair and model ID', async () => {
  const { manager, directory, profile, requests, data, payloads, catalog } = fixture()
  requests.mockResolvedValueOnce(new Response(data.standard))
    .mockResolvedValueOnce(new Response(payloads.get(catalog.standard.projector.url)))
    .mockResolvedValueOnce(new Response('bad'))
  await manager.install('all')
  expect(await finish(manager)).toMatchObject({
    installed: { standard: true, uncensored: false }, error: expect.any(String),
  })
  const [first] = await readLibrary(profile)
  expect(readdirSync(directory).sort()).toEqual([catalog.standard.filename, 'vision'].sort())
  expect(readdirSync(join(directory, 'vision'))).toEqual([catalog.standard.projector.filename])
  requests.mockClear()
  await manager.install('all')
  expect((await finish(manager)).installed).toEqual({ standard: true, uncensored: true })
  expect((await readLibrary(profile))[0]).toEqual(first)
  expect(requests.mock.calls.map(([url]) => url.href)).toEqual([catalog.uncensored.url, catalog.uncensored.projector.url])
})

test('cancel, concurrent requests and shutdown cannot leak partial models or restart a closed manager', async () => {
  const { manager, requests, profile, directory } = fixture()
  requests.mockImplementation((url, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason))
  }))
  await manager.install('../bad')
  expect(requests).not.toHaveBeenCalled()
  for (const action of ['cancel', 'stop']) {
    await manager.install('uncensored')
    await vi.waitFor(() => expect(requests).toHaveBeenCalled())
    expect((await manager.install('all')).active.target).toBe('uncensored')
    expect(requests).toHaveBeenCalledOnce()
    await manager[action]()
    expect(manager.isBusy()).toBe(false)
    expect(readdirSync(directory)).toEqual([])
    expect(await readLibrary(profile)).toEqual([])
    requests.mockClear()
  }
  expect((await manager.install('all')).active).toBeUndefined()
})

test('refuses redirected installation folders before making a network request', async () => {
  const { app, manager, directory, requests } = fixture()
  const other = join(app, 'redirect')
  mkdirSync(other)
  symlinkSync(other, directory, 'junction')
  await manager.install('all')
  expect((await finish(manager)).error).toBeTruthy()
  expect(requests).not.toHaveBeenCalled()
  expect(readdirSync(other)).toEqual([])
})
