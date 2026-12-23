import { createHash, randomUUID } from 'node:crypto'
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { inspectModel, saveLibrary } from '../electron/local-models/library.cjs'
import { createModelRuntime } from '../electron/local-models/runtime.cjs'
import { ggufFixture } from './gguf-fixture'

const hash = data => createHash('sha256').update(data).digest('hex')

async function fixture({ copy = false, category = 'standard' } = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'redstein-match-'))
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
  const ollamaRoot = join(directory, 'models')
  const folder = join(ollamaRoot, 'manifests', 'registry.ollama.ai', 'library', 'test')
  mkdirSync(folder, { recursive: true })
  mkdirSync(join(ollamaRoot, 'blobs'))
  const weights = ggufFixture()
  const sha256 = hash(weights)
  const blob = join(ollamaRoot, 'blobs', 'sha256-' + sha256)
  writeFileSync(blob, weights)
  const layer = { mediaType: 'application/vnd.ollama.image.model', digest: 'sha256:' + sha256, size: weights.length }
  const manifest = join(folder, 'latest')
  const text = JSON.stringify({ schemaVersion: 2, layers: [layer] })
  writeFileSync(manifest, text)
  const signal = new AbortController().signal
  const file = copy ? join(directory, 'other.gguf') : blob
  if (copy) copyFileSync(blob, file)
  const model = await inspectModel(file, signal, copy ? undefined : sha256)
  const entry = { ...model, name: 'Custom library label', id: randomUUID(), category }
  const save = changes => saveLibrary(directory, [{ ...entry, ...changes }], signal)
  await save({})
  const runtime = createModelRuntime({
    directory, ollamaRoot,
    checkMemory: async () => ({}),
    watchMemory: () => vi.fn(),
    verifyBackend: async () => 'verified.exe',
    startServer: async () => {
      const closed = Promise.withResolvers()
      return { stop: () => closed.resolve(), closed: closed.promise }
    },
  })
  const match = (tag = 'test:latest', group = category) => runtime.matchOllama(tag, group, signal)
  const load = async () => expect((await runtime.load(entry.id, 'cpu')).phase).toBe('ready')
  onTestFinished(() => runtime.unload())
  return { runtime, folder, manifest, blob, entry, layer, text, weights, load, match, save }
}

test('verifies the exact tag before grouping aliases and preserves the reviewed library name', async () => {
  const { folder, manifest, text, entry, load, match, save } = await fixture()
  copyFileSync(manifest, join(folder, 'alias'))
  const custom = join(folder, '..', '..', '..', 'hf.co', 'author', 'model')
  mkdirSync(custom, { recursive: true })
  copyFileSync(manifest, join(custom, 'Q4_K_M'))
  expect(await match()).toHaveProperty('error')
  await load()
  const expected = {
    id: entry.id, name: entry.name, sha256: entry.sha256, stamp: entry.stamp, fingerprint: hash(text),
  }
  expect(await match()).toEqual(expected)
  expect(await match('test:alias')).toEqual(expected)
  expect(await match('hf.co/author/model:Q4_K_M')).toEqual(expected)
  await save({ name: 'Renamed' })
  expect(await match()).toEqual({ ...expected, name: 'Renamed' })
  writeFileSync(manifest, text + '\n')
  expect(await match()).toEqual({ ...expected, name: 'Renamed', fingerprint: hash(text + '\n') })
  rmSync(manifest)
  expect(await match()).toHaveProperty('error')
  expect(await match('test:alias')).toHaveProperty('id', entry.id)
})

test('rejects changed metadata, stale copies and a same-size substitution of the source blob', async () => {
  const { weights, blob, entry, load, match, save } = await fixture({ copy: true, category: 'uncensored' })
  await load()
  const preview = await match()
  expect(preview).toMatchObject({ id: entry.id, sha256: entry.sha256 })
  expect(await match()).toEqual(preview)
  expect(await match('test:latest', 'standard')).toHaveProperty('error')
  await save({ category: 'standard' })
  expect(await match()).toHaveProperty('error')
  await save({ sha256: '0'.repeat(64) })
  expect(await match()).toHaveProperty('error')
  await save({})
  weights[weights.length - 1] = 1
  writeFileSync(blob, weights)
  expect(await match()).toHaveProperty('error')
  copyFileSync(entry.path, blob)
  expect(await match()).toHaveProperty('id', entry.id)
  rmSync(entry.path)
  expect(await match()).toHaveProperty('error')
})

test('rejects unsafe tags, linked manifests, unsupported dependencies and a retargeted tag', async () => {
  const { load, match, manifest, folder, layer } = await fixture()
  await load()
  for (const tag of ['test', 'test:other', 'test:latest:alt', '../test:latest', 'test:../latest', 'test:cloud', 'test\\:latest']) {
    expect(await match(tag)).toHaveProperty('error')
  }
  const target = folder + '-old'
  renameSync(folder, target)
  symlinkSync(target, folder, 'junction')
  expect(await match()).toHaveProperty('error')
  const moved = join(target, 'latest')
  expect(await match('test-old:latest')).toHaveProperty('id')
  for (const layers of [
    [layer, { mediaType: 'application/vnd.ollama.image.adapter' }],
    [layer, layer], [{ ...layer, size: 1 }], [{ ...layer, digest: 'sha256:' + 'f'.repeat(64) }],
  ]) {
    writeFileSync(moved, JSON.stringify({ schemaVersion: 2, layers }))
    const result = await match('test-old:latest')
    expect(result.error).toBeTruthy()
    expect(result.error).not.toContain(manifest)
  }
})

test('discards matches interrupted by cancellation, unload or reloading the same entry', async () => {
  const { load, match, runtime, blob } = await fixture()
  await load()
  expect(await runtime.matchOllama('test:latest', 'standard', AbortSignal.abort())).toHaveProperty('error')
  const pending = match()
  await runtime.unload()
  await load()
  expect(await pending).toHaveProperty('error')
  expect(await match()).toHaveProperty('id')
  rmSync(blob)
  expect(await match()).toHaveProperty('error')
})
