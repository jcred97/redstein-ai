import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { checkMemory, selectContext, watchMemory } from '../electron/local-models/memory.cjs'
import { chatCatalog } from '../electron/local-models/chat-catalog.cjs'
import { verifyBackend } from '../electron/local-models/bundle.cjs'
import { archives } from '../scripts/llama-release.mjs'

const GiB = 1024 ** 3
const uuid = 'GPU-00000000-1111-2222-3333-444444444444'

test('checks RAM on either backend and queries NVIDIA only when needed', async () => {
  const gpu = vi.fn().mockResolvedValue(uuid + ', 6144\r\n')
  const memory = { available: () => 8 * GiB, gpu }
  expect(await checkMemory(4 * GiB, 'cpu', memory)).toEqual({ freeRam: 8 * GiB, requiredRam: 8 * GiB })
  for (const backend of ['cpu', 'cuda']) {
    expect((await checkMemory(4 * GiB + 1, backend, memory)).error).toMatch(/RAM/)
  }
  expect(gpu).not.toHaveBeenCalled()
  expect(await checkMemory(4 * GiB, 'cuda', memory)).toEqual({
    freeRam: 8 * GiB, requiredRam: 8 * GiB, requiredVram: 6 * GiB, freeVram: 6 * GiB, gpuId: uuid,
  })
})

test('fails closed for low, unknown or ambiguous NVIDIA memory', async () => {
  const gpu = vi.fn().mockRejectedValueOnce(new Error('private path'))
  const memory = { available: () => 12 * GiB, gpu }
  expect((await checkMemory(GiB, 'cuda', memory)).error).toMatch(/^Could not check NVIDIA/)
  for (const report of [uuid + ', 3071', uuid + ', N/A', uuid + ', 9999\n' + uuid + ', 9999', 'invalid, 9999']) {
    gpu.mockResolvedValueOnce(report)
    expect((await checkMemory(GiB, 'cuda', memory)).error).toMatch(/NVIDIA/)
  }
})

test.each([
  ['standard', 0.75],
  ['uncensored', 1.5],
])('reserves RAM and VRAM for %s vision even at 4096 tokens', async (category, extraGiB) => {
  const { bytes: size, sha256, projector } = chatCatalog[category]
  const requiredRam = size + (4 + extraGiB) * GiB
  const requiredVram = size + (2 + extraGiB) * GiB
  const gpuMiB = Math.ceil(requiredVram / (1024 ** 2))
  const gpu = vi.fn().mockResolvedValueOnce(uuid + ', ' + (gpuMiB - 1)).mockResolvedValue(uuid + ', ' + gpuMiB)
  const options = { projectorBytes: projector.bytes, available: () => requiredRam, gpu }
  for (const backend of ['cpu', 'cuda']) {
    const low = await checkMemory(size, backend, { ...options, available: () => requiredRam - 1 })
    expect(low.error).toMatch(/RAM/)
    expect(gpu).not.toHaveBeenCalled()
    if (backend === 'cuda') expect((await checkMemory(size, backend, options)).error).toMatch(/NVIDIA/)
    const memory = await checkMemory(size, backend, options)
    expect(memory.error).toBeUndefined()
    expect(memory.requiredRam).toBe(requiredRam)
    expect(memory.requiredVram).toBe(backend === 'cuda' ? requiredVram : undefined)
    expect(selectContext({ size, sha256 }, backend, memory, projector.bytes)).toEqual({ contextSize: 4096, memory })
  }
})

test.each([
  ['standard', 'cuda', 16384, 12, 9],
  ['standard', 'cuda', 8192, 11, 8.75],
  ['uncensored', 'cuda', 16384, 11, 8],
  ['uncensored', 'cuda', 8192, 10, 7.5],
  ['standard', 'cpu', 8192, 16],
  ['uncensored', 'cpu', 8192, 11],
  ['standard', 'cuda', 16384, 12.75, 9.75, true],
  ['standard', 'cuda', 8192, 11.75, 9.5, true],
  ['uncensored', 'cuda', 16384, 12.5, 9.5, true],
  ['uncensored', 'cuda', 8192, 11.5, 9, true],
  ['standard', 'cpu', 8192, 16.75, undefined, true],
  ['uncensored', 'cpu', 8192, 12.5, undefined, true],
])('selects the %s %s window of %i tokens at %f GiB RAM', async (category, backend, contextSize, ram, vram, vision) => {
  const { bytes: size, sha256, projector } = chatCatalog[category]
  const projectorBytes = vision ? projector.bytes : undefined
  const model = { size, sha256, name: 'Renamed' }
  const memory = await checkMemory(size, backend, {
    available: () => ram * GiB, gpu: () => uuid + ', ' + (vram * 1024), projectorBytes,
  })
  expect(memory.error).toBeUndefined()
  const select = overrides => selectContext(model, backend, { ...memory, ...overrides }, projectorBytes)
  const selected = select()
  expect(selected.contextSize).toBe(contextSize)
  expect(selected.memory.requiredRam).toBe(memory.freeRam)
  expect(selected.memory.requiredVram).toBe(memory.freeVram)
  expect(select({ freeRam: memory.freeRam - 1 }).contextSize).toBe(contextSize / 2)
  if (backend === 'cuda') {
    expect(select({ freeVram: memory.freeVram - 1 }).contextSize).toBe(contextSize / 2)
  } else {
    expect(select({ freeRam: 64 * GiB }).contextSize).toBe(8192)
  }
})

test('a model name or a partial fingerprint cannot enable a larger context', () => {
  const memory = { freeRam: 64 * GiB, freeVram: 24 * GiB }
  for (const { bytes: size, sha256, modelName: name } of Object.values(chatCatalog)) {
    for (const model of [{ name, size, sha256: '0'.repeat(64) }, { name, size: size - 1, sha256 }]) {
      expect(selectContext(model, 'cuda', memory)).toEqual({ contextSize: 4096, memory })
    }
  }
})

test('memory guard tolerates brief pressure, stops once and disconnects on cleanup', () => {
  vi.useFakeTimers()
  onTestFinished(() => vi.useRealTimers())
  const stop = vi.fn()
  let free = 0
  const unwatch = watchMemory(stop, () => free)
  vi.advanceTimersByTime(400)
  free = GiB
  vi.advanceTimersByTime(200)
  free = 0
  vi.advanceTimersByTime(400)
  expect(stop).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1000)
  expect(stop).toHaveBeenCalledTimes(1)
  unwatch()
  watchMemory(stop, () => 0)()
  vi.advanceTimersByTime(1000)
  expect(stop).toHaveBeenCalledTimes(1)
})

test('runtime rejects unpinned engines, extra files, altered binaries and cancelled verification', async () => {
  const root = mkdtempSync(join(tmpdir(), 'redstein-backend-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const controller = new AbortController()
  await expect(verifyBackend(root, '..', controller.signal)).rejects.toThrow(/Unknown/)
  for (const backend of ['cpu', 'cuda']) {
    const folder = join(root, 'llama', backend)
    mkdirSync(folder, { recursive: true })
    for (const asset of archives.filter(item => item.backend === backend)) {
      for (const name of asset.members) writeFileSync(join(folder, name), 'fixture')
    }
    await expect(verifyBackend(root, backend, controller.signal)).rejects.toThrow(/Invalid/)
    writeFileSync(join(folder, 'unexpected.dll'), 'fixture')
    await expect(verifyBackend(root, backend, controller.signal)).rejects.toThrow(/Unexpected/)
  }
  controller.abort()
  await expect(verifyBackend(root, 'cuda', controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
})
