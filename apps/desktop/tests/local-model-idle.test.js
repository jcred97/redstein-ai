import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { inspectModel, saveLibrary } from '../electron/local-models/library.cjs'
import { createModelRuntime } from '../electron/local-models/runtime.cjs'
import { ggufFixture } from './gguf-fixture'

const minute = 60_000

async function fixture() {
  const directory = mkdtempSync(join(tmpdir(), 'redstein-idle-'))
  onTestFinished(() => {
    vi.useRealTimers()
    rmSync(directory, { recursive: true, force: true })
  })
  const file = join(directory, 'tiny.gguf')
  const signal = new AbortController().signal
  const model = crypto.randomUUID()
  writeFileSync(file, ggufFixture())
  await saveLibrary(directory, [{ ...await inspectModel(file, signal), id: model, category: 'standard' }], signal)
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  const servers = []
  const unwatch = vi.fn()
  const runtime = createModelRuntime({
    directory,
    checkMemory: async () => ({}),
    verifyBackend: async () => 'verified.exe',
    watchMemory: () => unwatch,
    startServer: async () => {
      const closed = Promise.withResolvers()
      const server = { closed: closed.promise, stop: vi.fn(() => closed.resolve()), chat: vi.fn() }
      servers.push(server)
      return server
    },
  })
  const load = async () => {
    expect(await runtime.load(model, 'cpu')).toMatchObject({ phase: 'ready' })
    return servers.at(-1)
  }
  const chat = (coding, recheckAfterWait) => runtime.chat({
    model, coding, signal, connection: 'llama-cpp', prompt: 'Hello', history: [], recheckAfterWait,
  })
  return { directory, runtime, unwatch, load, chat }
}

test('status polling leaves the 15-minute deadline intact and expiry releases the server and memory monitor', async () => {
  const { runtime, load, unwatch } = await fixture()
  const server = await load()
  const deadline = Date.now() + 15 * minute
  await vi.advanceTimersByTimeAsync(15 * minute - 1)
  expect(runtime.status()).toMatchObject({ phase: 'ready', idleDeadline: deadline })
  expect(server.stop).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(server.stop).toHaveBeenCalledOnce()
  expect(unwatch).toHaveBeenCalledOnce()
  expect(runtime.status()).toEqual({ phase: 'idle', idleMinutes: 15 })
})

test.each([false, true])('protects a long generation and restarts the full timer after it ends, coding=%s', async coding => {
  const { runtime, load, chat } = await fixture()
  const server = await load()
  const reply = Promise.withResolvers()
  const started = Promise.withResolvers()
  server.chat.mockImplementation(() => {
    started.resolve()
    return reply.promise
  })
  await vi.advanceTimersByTimeAsync(14 * minute)
  const pending = chat(coding)
  await started.promise
  expect(await runtime.setIdleMinutes(5)).toMatchObject({ busy: true, idleMinutes: 5 })
  expect(runtime.status().idleDeadline).toBeUndefined()
  await vi.advanceTimersByTimeAsync(60 * minute)
  expect(server.stop).not.toHaveBeenCalled()
  reply.resolve({ reply: 'Done' })
  expect(await pending).toEqual({ reply: 'Done' })
  expect(runtime.status().idleDeadline).toBe(Date.now() + 5 * minute)
  await vi.advanceTimersByTimeAsync(5 * minute)
  expect(server.stop).toHaveBeenCalledOnce()
})

test('a failed queued Coding recheck skips generation and lets the next request restart the idle timer', async () => {
  const { runtime, load, chat } = await fixture()
  const server = await load()
  const firstReply = Promise.withResolvers()
  server.chat.mockReturnValueOnce(firstReply.promise).mockResolvedValueOnce({ reply: 'Last' })
  const recheck = vi.fn().mockResolvedValue({ error: 'File changed' })
  const first = chat(true, recheck)
  const stale = chat(true, recheck)
  const last = chat(false)
  expect(recheck).not.toHaveBeenCalled()
  firstReply.resolve({ reply: 'First' })
  expect(await first).toEqual({ reply: 'First' })
  expect(await stale).toEqual({ error: 'File changed' })
  expect(await last).toEqual({ reply: 'Last' })
  expect(recheck).toHaveBeenCalledOnce()
  expect(server.chat).toHaveBeenCalledTimes(2)
  expect(runtime.status().idleDeadline).toBe(Date.now() + 15 * minute)
  await runtime.unload()
})

test('changing the timeout restarts it, Never persists and manual unloading cancels the old timer', async () => {
  const { runtime, load, directory } = await fixture()
  const first = await load()
  await vi.advanceTimersByTimeAsync(10 * minute)
  expect((await runtime.setIdleMinutes(30)).idleDeadline).toBe(Date.now() + 30 * minute)
  await vi.advanceTimersByTimeAsync(29 * minute)
  expect(first.stop).not.toHaveBeenCalled()
  await runtime.unload()
  const next = await load()
  await vi.advanceTimersByTimeAsync(2 * minute)
  expect(next.stop).not.toHaveBeenCalled()
  expect((await runtime.setIdleMinutes(0)).idleDeadline).toBeUndefined()
  expect(createModelRuntime({ directory }).status().idleMinutes).toBe(0)
  await vi.advanceTimersByTimeAsync(120 * minute)
  expect(next.stop).not.toHaveBeenCalled()
  expect((await runtime.setIdleMinutes(60)).idleDeadline).toBe(Date.now() + 60 * minute)
  await vi.advanceTimersByTimeAsync(60 * minute)
  expect(next.stop).toHaveBeenCalledOnce()
})

test('invalid settings and failed writes preserve the active timeout', async () => {
  const { runtime, directory, load } = await fixture()
  const file = join(directory, 'local-model-idle.json')
  writeFileSync(file, '{"idleMinutes":-1}')
  expect(createModelRuntime({ directory }).status().idleMinutes).toBe(15)
  await load()
  const original = runtime.status()
  await vi.advanceTimersByTimeAsync(minute)
  expect(await runtime.setIdleMinutes('5')).toHaveProperty('error')
  rmSync(file)
  mkdirSync(file)
  expect(await runtime.setIdleMinutes(0)).toHaveProperty('error')
  expect(runtime.status()).toEqual(original)
  await runtime.unload()
})
