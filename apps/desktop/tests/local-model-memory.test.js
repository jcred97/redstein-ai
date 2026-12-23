import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { checkMemory, watchMemory } from '../electron/local-models/memory.cjs'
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
