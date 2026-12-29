import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { checkMemory, selectContext, watchMemory } from '../electron/local-models/memory.cjs'
import { verifyBackend } from '../electron/local-models/bundle.cjs'
import { archives } from '../scripts/llama-release.mjs'

const { chatCatalog } = createRequire(import.meta.url)('../electron/local-models/chat-catalog.cjs')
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

const layout = { layers: Array(4).fill(GiB), embeddingBytes: GiB, outputBytes: 0 }

test.each([0, GiB / 2])('splits the GPU tail and accounts for an output tensor of %i bytes', async outputBytes => {
  const size = 5 * GiB + outputBytes
  const gpuBytes = 2 * GiB + (outputBytes || GiB)
  const requiredRam = 7.125 * GiB
  const requiredVram = gpuBytes + 2.875 * GiB
  const check = (ram, vram, projectorBytes) => checkMemory(size, 'cuda', {
    available: () => ram, gpu: () => uuid + ', ' + (vram / 2 ** 20), projectorBytes,
    readLayout: async () => ({ ...layout, outputBytes }),
  })
  const split = { gpuLayers: 3, totalLayers: 5, cpuBytes: 3 * GiB, gpuBytes }
  expect(await check(requiredRam, requiredVram)).toEqual({
    freeRam: requiredRam, freeVram: requiredVram, requiredRam, requiredVram, gpuId: uuid, split,
  })
  expect((await check(requiredRam - 1, requiredVram)).error).toMatch(/split/)
  expect((await check(requiredRam, requiredVram - 2 ** 20)).error).toMatch(/split/)
  const projector = chatCatalog.standard.projector.bytes
  expect((await check(requiredRam, requiredVram, projector)).error).toMatch(/split/)
  expect((await check(requiredRam + 0.75 * GiB, requiredVram + 0.25 * GiB, projector)).split).toEqual(split)
})

test('maximizes the smaller free margin using actual layer sizes', async () => {
  const readLayout = async () => ({ ...layout, layers: [0.25 * GiB, 0.25 * GiB, 1.5 * GiB, 2 * GiB] })
  const result = await checkMemory(5 * GiB, 'cuda', {
    available: () => 8 * GiB, gpu: () => uuid + ', 6144', readLayout,
  })
  expect(result.split).toEqual({ gpuLayers: 2, totalLayers: 5, cpuBytes: 3 * GiB, gpuBytes: 3 * GiB })
})

test('skips layout inspection on ordinary loads and when no split can fit or the GPU is unknown', async () => {
  const readLayout = vi.fn()
  const gpu = vi.fn().mockResolvedValue(uuid + ', 12288')
  const check = (backend, ram) => checkMemory(5 * GiB, backend, { available: () => ram * GiB, gpu, readLayout })
  expect((await check('cpu', 8)).error).toMatch(/RAM/)
  expect((await check('cuda', 4)).error).toMatch(/RAM/)
  expect(gpu).not.toHaveBeenCalled()
  expect(await check('cuda', 9)).not.toHaveProperty('split')
  gpu.mockResolvedValueOnce('unavailable')
  expect((await check('cuda', 8)).error).toMatch(/NVIDIA/)
  expect(readLayout).not.toHaveBeenCalled()
})

test('uses RAM available after the GPU query and after the layer read', async () => {
  let ram = 10 * GiB
  const gpu = async () => {
    ram = 8 * GiB
    return uuid + ', 12288'
  }
  const readLayout = vi.fn(async () => {
    ram = 4 * GiB
    return layout
  })
  const options = { available: () => ram, gpu }
  expect((await checkMemory(5 * GiB, 'cuda', options)).error).toMatch(/RAM/)
  ram = 10 * GiB
  const result = await checkMemory(5 * GiB, 'cuda', { ...options, readLayout })
  expect(readLayout).toHaveBeenCalledOnce()
  expect(result).toMatchObject({ freeRam: 4 * GiB, error: expect.stringMatching(/split/) })
  expect(result).not.toHaveProperty('split')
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

test('a catalog model uses 4096 tokens on backends without a measured context profile', () => {
  const memory = { freeRam: 64 * GiB, freeVram: 24 * GiB }
  const model = { size: GiB, sha256: 'a'.repeat(64) }
  chatCatalog.testModel = {
    category: 'standard', bytes: model.size, sha256: model.sha256,
    contextWindows: { cpu: [{ tokens: 8192, ramGiB: 8 }] },
  }
  onTestFinished(() => { delete chatCatalog.testModel })
  expect(selectContext(model, 'cpu', memory).contextSize).toBe(8192)
  expect(selectContext(model, 'cuda', memory)).toEqual({ contextSize: 4096, memory })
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
  const unwatch = watchMemory(stop, { available: () => free })
  vi.advanceTimersByTime(400)
  free = GiB
  vi.advanceTimersByTime(200)
  free = 0
  vi.advanceTimersByTime(400)
  expect(stop).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1000)
  expect(stop).toHaveBeenCalledTimes(1)
  unwatch()
  watchMemory(stop, { available: () => 0 })()
  vi.advanceTimersByTime(1000)
  expect(stop).toHaveBeenCalledTimes(1)
})

test.each([uuid + ', 2047', uuid.replace('1111', '2222') + ', 8192', 'unavailable'])(
  'unloads a split on low or unverifiable GPU memory (%s)', async report => {
    vi.useFakeTimers()
    onTestFinished(() => vi.useRealTimers())
    const stop = vi.fn()
    const gpu = vi.fn().mockResolvedValueOnce(uuid + ', 2048').mockResolvedValue(report)
    watchMemory(stop, { available: () => 2.5 * GiB, splitGpuId: uuid, gpu })
    await vi.advanceTimersByTimeAsync(2000)
    expect(stop).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(8000)
    expect(stop).toHaveBeenCalledExactlyOnceWith(expect.stringMatching(/NVIDIA/))
    expect(gpu).toHaveBeenCalledTimes(2)
  })

test.each(['cancel', 'pressure'])('split GPU probes never overlap or outlive %s', async cause => {
  vi.useFakeTimers()
  onTestFinished(() => vi.useRealTimers())
  const pending = Promise.withResolvers()
  const gpu = vi.fn(() => pending.promise)
  const stop = vi.fn()
  let free = 3 * GiB
  const unwatch = watchMemory(stop, { available: () => free, splitGpuId: uuid, gpu })
  await vi.advanceTimersByTimeAsync(6500)
  expect(gpu).toHaveBeenCalledOnce()
  if (cause === 'cancel') unwatch()
  else free = 2.5 * GiB - 1
  await vi.advanceTimersByTimeAsync(200)
  expect(gpu.mock.calls[0][0].aborted).toBe(true)
  pending.reject(new Error('unavailable'))
  await vi.advanceTimersByTimeAsync(5000)
  expect(gpu).toHaveBeenCalledOnce()
  expect(stop).toHaveBeenCalledTimes(cause === 'cancel' ? 0 : 1)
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
