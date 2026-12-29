import { expect, test } from 'vitest'
import { chatCatalog, installIds, modelIdentity, visionProjector } from '../electron/local-models/chat-catalog.cjs'

const entries = Object.entries(chatCatalog)

test('chat catalog has one default per category and distinct model and projector files', () => {
  const defaults = installIds('all').map(id => chatCatalog[id].category)
  expect(defaults.sort()).toEqual(['standard', 'uncensored'])
  const models = Object.values(chatCatalog)
  expect(new Set(models.map(entry => entry.sha256)).size).toBe(models.length)
  for (const files of [models, models.map(entry => entry.projector).filter(Boolean)]) {
    expect(new Set(files.map(file => file.filename.toLowerCase())).size).toBe(files.length)
  }
})

test.each(entries)('catalog entry %s has a pinned download and matches only its own files', (id, entry) => {
  expect(id).toMatch(/^[a-z][a-z0-9_-]*$/)
  expect(id).not.toBe('all')
  expect(installIds(id)).toEqual([id])
  expect(['standard', 'uncensored']).toContain(entry.category)
  expect(entry.modelName.trim()).not.toBe('')
  for (const file of [entry, entry.projector].filter(Boolean)) {
    expect(file.name.trim()).not.toBe('')
    expect(file.name.length).toBeLessThanOrEqual(120)
    expect(file.filename).toMatch(/^[^\\/:*?"<>|]+\.gguf$/i)
    expect(file.url).toMatch(/^https:\/\/huggingface\.co\/[^/]+\/[^/]+\/resolve\/[a-f0-9]{40}\//)
    expect(Number.isSafeInteger(file.bytes) && file.bytes > 0).toBe(true)
    expect(file.sha256).toMatch(/^[a-f0-9]{64}$/)
  }
  const model = { category: entry.category, path: entry.filename, size: entry.bytes, sha256: entry.sha256 }
  expect(modelIdentity(model)).toBe(entry.modelName)
  expect(visionProjector(model)).toBe(entry.projector)
  expect(visionProjector({ ...model, size: entry.bytes - 1 })).toBeUndefined()
})
