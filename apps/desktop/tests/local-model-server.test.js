import { EventEmitter } from 'node:events'
import { dirname, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { expect, test, vi } from 'vitest'
import { startServer } from '../electron/local-models/server.cjs'

const gpuId = 'GPU-01234567-89ab-cdef-1234-56789abcdef0'
const executable = resolve('private directory', 'llama-server.exe')
const path = resolve('private directory', 'weights.gguf')

function fixture({ backend = 'cpu', offload = true, timeoutMs, denied = 401, content = 'Ready' } = {}) {
  const controller = new AbortController()
  const child = Object.assign(new EventEmitter(), { stdout: new PassThrough(), stderr: new PassThrough() })
  child.kill = vi.fn(() => child.emit('close', null))
  const launch = vi.fn(() => child)
  const fetchRequest = vi.fn(async (url, { headers }) => {
    if (url.endsWith('/health')) {
      if (offload && backend === 'cuda') {
        child.stdout.write('CUDA0 model buffer size = 1024 MiB\n')
        child.stderr.write('offloaded 36/36 layers to GPU\n')
      }
      return new Response('{}')
    }
    if (!headers) return new Response('{}', { status: denied })
    return Response.json({ choices: [{ message: { role: 'assistant', content } }] })
  })
  const start = () => startServer({ executable, path, backend, signal: controller.signal, gpuId },
    { launch, fetchRequest, getPort: async () => 45678, timeoutMs })
  return { controller, child, launch, fetchRequest, start }
}

test.each(['cpu', 'cuda'])('isolates the %s server and checks authentication before a synthetic prompt', async backend => {
  const { child, launch, fetchRequest, start } = fixture({ backend })
  const server = await start()
  const [file, args, options] = launch.mock.calls[0]
  expect(file).toBe(executable)
  expect(options).toMatchObject({ cwd: dirname(executable), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
  expect(options.env).toEqual({
    SystemRoot: process.env.SystemRoot, WINDIR: process.env.SystemRoot, TMP: process.env.TMP, TEMP: process.env.TEMP,
    LLAMA_API_KEY: expect.stringMatching(/^[a-f0-9]{64}$/), ...(backend === 'cuda' && { CUDA_VISIBLE_DEVICES: gpuId }),
  })
  expect(args).toEqual([
    '-m', path, '-a', 'local', '-ngl', backend === 'cpu' ? '0' : '99', '-np', '1', '-c', '4096',
    '--host', '127.0.0.1', '--port', '45678', '--offline', '--no-ui', '--no-mmproj', '--reasoning', 'off', '-lv', '4',
  ])
  const requests = fetchRequest.mock.calls
  expect(requests.map(([url]) => url)).toEqual(['/health', '/v1/chat/completions', '/v1/chat/completions']
    .map(route => 'http://127.0.0.1:45678' + route))
  expect(requests.every(([, options]) => options.redirect === 'error')).toBe(true)
  expect(requests[1][1].headers).toBeUndefined()
  expect(requests[2][1].headers.Authorization).toBe('Bearer ' + options.env.LLAMA_API_KEY)
  const body = JSON.parse(requests[2][1].body)
  expect(body.messages).toEqual([{ role: 'user', content: 'Reply with only the word READY.' }])
  expect(body.tools).toBeUndefined()
  expect(child.kill).not.toHaveBeenCalled()
  await Promise.all([server.stop(), server.stop(), server.closed])
  expect(child.kill).toHaveBeenCalledOnce()
})

test('uses a new key each time and never applies the startup deadline to a loaded server', async () => {
  const keys = []
  for (let i = 0; i < 2; i++) {
    const { start, launch, controller, child } = fixture({ timeoutMs: 25 })
    const server = await start()
    keys.push(launch.mock.calls[0][2].env.LLAMA_API_KEY)
    await delay(35)
    expect(child.kill).not.toHaveBeenCalled()
    controller.abort()
    await server.closed
    expect(child.kill).toHaveBeenCalledOnce()
  }
  expect(keys[0]).not.toEqual(keys[1])
})

test.each([
  [{ backend: 'cuda', offload: false }, /GPU/],
  [{ denied: 200 }, /chat check/],
  [{ content: '   ' }, /chat check/],
  [{ content: {} }, /chat check/],
])('rejects an unverified load and closes the process for %j', async (options, message) => {
  const { start, child, fetchRequest } = fixture(options)
  await expect(start()).rejects.toThrow(message)
  expect(child.kill).toHaveBeenCalledOnce()
  if (options.denied === 200) expect(fetchRequest).toHaveBeenCalledTimes(2)
})

test('cancels while waiting for health and waits for actual closure even if kill reports success', async () => {
  const { start, child, controller, fetchRequest } = fixture()
  child.kill.mockReturnValue(true)
  fetchRequest.mockImplementationOnce(async () => {
    controller.abort()
    return new Response('{}', { status: 503 })
  })
  const settled = vi.fn()
  const pending = start().finally(settled)
  await vi.waitFor(() => expect(child.kill).toHaveBeenCalledOnce())
  expect(settled).not.toHaveBeenCalled()
  child.emit('close', 0)
  await expect(pending).rejects.toThrow(/cancelled/)
  expect(fetchRequest).toHaveBeenCalledOnce()
})

test('times out on a server that never becomes ready', async () => {
  const { start, child, fetchRequest } = fixture({ timeoutMs: 25 })
  fetchRequest.mockResolvedValue(new Response('{}', { status: 503 }))
  await expect(start()).rejects.toThrow(/too long/)
  expect(child.kill).toHaveBeenCalledOnce()
})

test('does not leak launch details or let early exit reach chat', async () => {
  const { start, launch, child, fetchRequest } = fixture()
  launch.mockImplementationOnce(() => { throw new Error(executable) })
  await expect(start()).rejects.toThrow(/^Could not start the local model server\.$/)
  fetchRequest.mockImplementationOnce(async () => {
    child.emit('close', 1)
    return new Response('{}')
  })
  await expect(start()).rejects.toThrow(/Could not start/)
  expect(fetchRequest).toHaveBeenCalledOnce()
  expect(child.kill).not.toHaveBeenCalled()
})

test('rejects invalid backend selection or cancellation before launch', async () => {
  const invalid = fixture({ backend: 'other' })
  await expect(invalid.start()).rejects.toThrow()
  expect(invalid.launch).not.toHaveBeenCalled()
  const cancelled = fixture()
  cancelled.controller.abort()
  await expect(cancelled.start()).rejects.toThrow(/cancelled/)
  expect(cancelled.launch).not.toHaveBeenCalled()
})
