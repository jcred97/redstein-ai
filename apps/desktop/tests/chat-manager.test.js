import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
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

function fixture(standard = ggufFixture()) {
  const app = mkdtempSync(join(tmpdir(), 'Redstein chat install '))
  const profile = join(app, 'profile')
  const directory = installLocation(true, join(app, 'Redstein.exe'), 'ignored', 'chat')
  const data = { standard, uncensored: ggufFixture({ name: 'Other model', architecture: 'qwen35' }) }
  const catalog = Object.fromEntries(Object.entries(chatCatalog).map(([id, entry]) =>
    [id, { ...entry, bytes: data[id].length, sha256: hash(data[id]) }]))
  const requests = vi.fn(async url => {
    const id = Object.keys(catalog).find(key => catalog[key].url === String(url))
    if (!id) throw new Error('Unexpected request')
    return new Response(data[id])
  })
  vi.stubGlobal('fetch', requests)
  onTestFinished(() => {
    vi.unstubAllGlobals()
    rmSync(app, { recursive: true, force: true })
  })
  const runtime = { status: vi.fn(() => ({ phase: 'idle' })) }
  const open = () => createChatManager({ directory, profile, runtime, catalog })
  const file = join(directory, catalog.standard.filename)
  return { app, directory, profile, catalog, data, file, requests, runtime, open, manager: open() }
}

async function finish(manager) {
  await vi.waitFor(() => expect(manager.isBusy()).toBe(false))
  return manager.status()
}

test('installs both verified GGUFs under Redstein and registers each once without loading either', async () => {
  const { app, directory, profile, catalog, requests, manager, open } = fixture()
  expect(directory).toBe(join(app, 'chat-models'))
  expect(installLocation(false, 'ignored', app, 'chat')).toBe(directory)
  expect((await manager.status()).installed).toEqual({ standard: false, uncensored: false })
  expect(requests).not.toHaveBeenCalled()
  const install = manager.install('all')
  expect(manager.isBusy()).toBe(true)
  expect((await install).active.target).toBe('all')
  expect(await finish(manager)).toMatchObject({ installed: { standard: true, uncensored: true }, error: undefined })
  expect(readdirSync(directory).sort()).toEqual(Object.values(catalog).map(row => row.filename).sort())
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
  expect(requests).toHaveBeenCalledTimes(2)
})

test('installs Gemma under a new ID when a previous Standard model is registered', async () => {
  const { app, manager, profile, requests } = fixture(ggufFixture({ name: 'Gemma 4 12B', architecture: 'gemma4' }))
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
  const { app, profile, data, manager, requests, runtime, file } = fixture()
  const manual = join(app, 'manual.gguf')
  writeFileSync(manual, data.standard)
  const row = { ...await inspectModel(manual, signal), id: randomUUID(), name: 'My model', category: 'standard' }
  await saveLibrary(profile, [row], signal)
  await manager.install('standard')
  expect((await finish(manager)).installed.standard).toBe(true)
  expect(await readLibrary(profile)).toEqual([row])
  rmSync(manual)
  runtime.status.mockReturnValueOnce({ phase: 'ready', id: row.id })
  await manager.install('standard')
  expect((await finish(manager)).error).toMatch(/Unload/)
  expect(requests).not.toHaveBeenCalled()
  await manager.install('standard')
  expect((await finish(manager)).installed.standard).toBe(true)
  expect((await readLibrary(profile))[0]).toMatchObject({ path: file, id: row.id, name: row.name })
  expect(requests).toHaveBeenCalledOnce()
})

test('rechecks unregistered files and refuses conflicting files, category changes and modified weights', async () => {
  const { directory, profile, data, file, manager, requests } = fixture()
  mkdirSync(directory)
  writeFileSync(file, Buffer.alloc(data.standard.length))
  await manager.install('standard')
  expect((await finish(manager)).error).toMatch(/unchanged/)
  expect(readFileSync(file).equals(Buffer.alloc(data.standard.length))).toBe(true)
  writeFileSync(file, data.standard)
  await manager.install('standard')
  expect((await finish(manager)).installed.standard).toBe(true)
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
  const { manager, directory, profile, requests, data } = fixture(failure === 'format' ? Buffer.from('invalid') : undefined)
  if (failure === 'digest') requests.mockResolvedValueOnce(new Response(Buffer.alloc(data.standard.length)))
  await manager.install('standard')
  expect((await finish(manager)).error).toMatch(/verification|GGUF/)
  expect(readdirSync(directory)).toEqual([])
  expect(await readLibrary(profile)).toEqual([])
})

test('retry after a second download failure keeps the already verified model and its ID', async () => {
  const { manager, directory, profile, requests, data, catalog } = fixture()
  requests.mockResolvedValueOnce(new Response(data.standard)).mockResolvedValueOnce(new Response('bad'))
  await manager.install('all')
  expect(await finish(manager)).toMatchObject({
    installed: { standard: true, uncensored: false }, error: expect.any(String),
  })
  const [first] = await readLibrary(profile)
  expect(readdirSync(directory)).toEqual([catalog.standard.filename])
  await manager.install('all')
  expect((await finish(manager)).installed).toEqual({ standard: true, uncensored: true })
  expect((await readLibrary(profile))[0]).toEqual(first)
  expect(requests).toHaveBeenCalledTimes(3)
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
