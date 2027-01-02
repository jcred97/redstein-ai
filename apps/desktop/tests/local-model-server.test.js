import { EventEmitter } from 'node:events'
import { dirname, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'
import { expect, test, vi } from 'vitest'
import { startServer } from '../electron/local-models/server.cjs'

const gpuId = 'GPU-01234567-89ab-cdef-1234-56789abcdef0'
const executable = resolve('private directory', 'llama-server.exe')
const path = resolve('private directory', 'weights.gguf')
const projectorPath = resolve('private directory', 'vision', 'mmproj.gguf')

function fixture({
  backend = 'cpu', offload = true, timeoutMs, denied = 401, content = 'Ready', contextSize, props, projectorPath, imageMaxTokens, split,
} = {}) {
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
    if (url.endsWith('/props')) return props ?? Response.json({ default_generation_settings: { n_ctx: contextSize } })
    return Response.json({ choices: [{ message: { role: 'assistant', content } }] })
  })
  const start = () => startServer({
    executable, path, backend, signal: controller.signal, gpuId, contextSize, projectorPath, imageMaxTokens, split,
  }, { launch, fetchRequest, getPort: async () => 45678, timeoutMs })
  return { controller, child, launch, fetchRequest, start }
}

test.each(['cpu', 'cuda'])('isolates the %s server and checks authentication before a synthetic prompt', async backend => {
  const { child, launch, fetchRequest, start } = fixture({ backend })
  const server = await start()
  const [file, args, options] = launch.mock.calls[0]
  expect(server.vision).toBe(false)
  expect(server).not.toHaveProperty('key')
  expect(server).not.toHaveProperty('port')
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

const split = { gpuLayers: 35, totalLayers: 49, cpuBytes: 2400 * 1024 ** 2, gpuBytes: 4900 * 1024 ** 2 }

function splitFixture({
  layers = 'offloaded 35/49 layers to GPU', cpu = 'CUDA_Host model buffer size =  2490.62 MiB',
  gpu = 'CUDA0 model buffer size =  4934.55 MiB', ...options
} = {}) {
  const result = fixture({ backend: 'cuda', contextSize: 4096, split, ...options })
  result.fetchRequest.mockImplementationOnce(async () => {
    result.child.stdout.write('0.02.765.137 I load_tensors: ' + layers + '\n')
    result.child.stderr.write('load_tensors:   ' + cpu + '\n' + gpu + '\n')
    return new Response('{}')
  })
  return result
}

test('uses the requested split with bounded batches and checks the 4096-token text server', async () => {
  const { start, launch, fetchRequest } = splitFixture()
  const server = await start()
  const [, args, options] = launch.mock.calls[0]
  expect(launch).toHaveBeenCalledOnce()
  expect(options.env.CUDA_VISIBLE_DEVICES).toBe(gpuId)
  expect(args).toEqual([
    '-m', path, '-a', 'local', '-ngl', '35', '-np', '1', '-c', '4096',
    '--host', '127.0.0.1', '--port', '45678', '--offline', '--no-ui', '--no-mmproj', '--reasoning', 'off', '-lv', '4',
    '--load-mode', 'none', '--no-repack', '--cache-ram', '0', '--no-warmup',
    '-t', '2', '-tb', '2', '--threads-http', '2', '--poll', '0', '--prio', '-1', '-b', '128', '-ub', '128',
  ])
  expect(fetchRequest).toHaveBeenCalledTimes(4)
  expect(fetchRequest).toHaveBeenLastCalledWith('http://127.0.0.1:45678/props', expect.objectContaining({
    method: 'GET', redirect: 'error', headers: { Authorization: 'Bearer ' + options.env.LLAMA_API_KEY },
  }))
  await server.stop()
})

test('accepts a split vision load at the buffer limits and preserves its projector and image cap', async () => {
  const props = Response.json({ default_generation_settings: { n_ctx: 4096 }, modalities: { vision: true } })
  const { start, launch } = splitFixture({
    projectorPath, imageMaxTokens: 512, props, cpu: 'CPU model buffer size = 2528 MiB', gpu: 'CUDA0 model buffer size = 5028 MiB',
  })
  const server = await start()
  const [, args] = launch.mock.calls[0]
  expect(args[args.indexOf('--mmproj') + 1]).toBe(projectorPath)
  expect(args[args.indexOf('--image-max-tokens') + 1]).toBe('512')
  expect(server.vision).toBe(true)
  await server.stop()
})

test.each([
  { backend: 'cpu' }, { contextSize: 8192 }, { contextSize: 16384 },
  { split: null }, { split: false }, { split: {} }, { split: { ...split, gpuLayers: 0 } },
  { split: { ...split, gpuLayers: '35' } }, { split: { ...split, gpuLayers: 35.5 } },
  { split: { ...split, gpuLayers: 49 } }, { split: { ...split, totalLayers: 34 } },
  { split: { ...split, totalLayers: 1026 } }, { split: { ...split, totalLayers: 49.5 } },
  { split: { ...split, cpuBytes: 0 } }, { split: { ...split, gpuBytes: -1 } },
  { split: { ...split, cpuBytes: 2 ** 53 } }, { split: { ...split, gpuBytes: 1.5 } },
])('rejects invalid split settings %j before launch', async options => {
  const { start, launch } = splitFixture(options)
  await expect(start()).rejects.toThrow(/Could not start/)
  expect(launch).not.toHaveBeenCalled()
})

test.each([
  { layers: '' }, { layers: 'offloaded 34/49 layers to GPU' }, { layers: 'offloaded 35/48 layers to GPU' },
  { layers: 'offloaded 35/49 layers to GPU\noffloaded 49/49 layers to GPU' },
  { cpu: '' }, { gpu: '' }, { cpu: 'CPU model buffer size = 0 MiB' }, { gpu: 'CUDA0 model buffer size = 0.00 MiB' },
  { cpu: 'CPU model buffer size = 2528.01 MiB' }, { gpu: 'CUDA0 model buffer size = 5028.01 MiB' },
  { cpu: 'CPU model buffer size = 2000 MiB\nCUDA_Host model buffer size = 529 MiB' },
  { gpu: 'CUDA0 compute buffer size = 4900 MiB' }, { gpu: 'CUDA1 model buffer size = 4900 MiB' },
  { gpu: 'clip_model_loader: CUDA0 model buffer size = 4900 MiB' },
])('closes an unverified split before the chat probe for %j', async report => {
  const { start, launch, child, fetchRequest } = splitFixture(report)
  await expect(start()).rejects.toThrow(/CPU and NVIDIA GPU split/)
  expect(launch).toHaveBeenCalledOnce()
  expect(child.kill).toHaveBeenCalledOnce()
  expect(fetchRequest).toHaveBeenCalledOnce()
})

test('waits for the split process to close after an incorrect context report without retrying', async () => {
  const props = Response.json({ default_generation_settings: { n_ctx: 2048 } })
  const { start, launch, child } = splitFixture({ props })
  child.kill.mockReturnValue(true)
  const settled = vi.fn()
  const pending = start().finally(settled)
  await vi.waitFor(() => expect(child.kill).toHaveBeenCalledOnce())
  expect(settled).not.toHaveBeenCalled()
  child.emit('close', 0)
  await expect(pending).rejects.toThrow(/4,096-token context window/)
  expect(launch).toHaveBeenCalledOnce()
})

test.each([
  ['cpu', 8192],
  ['cuda', 16384],
])('verifies the requested %s context of %i tokens with the authenticated server', async (backend, contextSize) => {
  const { launch, fetchRequest, start } = fixture({ backend, contextSize })
  const server = await start()
  const [, args, options] = launch.mock.calls[0]
  expect(args[args.indexOf('-c') + 1]).toBe(String(contextSize))
  expect(args[args.indexOf('-np') + 1]).toBe('1')
  expect(args[args.indexOf('--cache-ram') + 1]).toBe('0')
  expect(fetchRequest).toHaveBeenCalledTimes(4)
  expect(fetchRequest).toHaveBeenLastCalledWith('http://127.0.0.1:45678/props', {
    method: 'GET', redirect: 'error', signal: fetchRequest.mock.calls[0][1].signal,
    headers: { Authorization: 'Bearer ' + options.env.LLAMA_API_KEY },
  })
  await server.stop()
})

test.each([
  ['cpu', 4096], ['cuda', 4096], ['cpu', 8192], ['cuda', 16384],
])('checks the %s vision server and its %i-token window before use', async (backend, contextSize) => {
  const props = Response.json({ default_generation_settings: { n_ctx: contextSize }, modalities: { vision: true } })
  const { launch, fetchRequest, start } = fixture({ backend, contextSize, projectorPath, props })
  const server = await start()
  const [, args, options] = launch.mock.calls[0]
  expect(args).not.toContain('--no-mmproj')
  expect(args[args.indexOf('--mmproj') + 1]).toBe(projectorPath)
  expect(args).not.toContain('--image-max-tokens')
  expect(fetchRequest).toHaveBeenCalledTimes(4)
  expect(fetchRequest).toHaveBeenLastCalledWith('http://127.0.0.1:45678/props', expect.objectContaining({
    method: 'GET', redirect: 'error', headers: { Authorization: 'Bearer ' + options.env.LLAMA_API_KEY },
  }))
  expect(server.vision).toBe(true)
  expect(server).not.toHaveProperty('projectorPath')
  await server.stop()
})

test('passes the selected vision detail cap only when configured and refuses malformed limits', async () => {
  const props = Response.json({ default_generation_settings: { n_ctx: 4096 }, modalities: { vision: true } })
  const { launch, start } = fixture({ backend: 'cuda', imageMaxTokens: 512, projectorPath, props })
  const server = await start()
  const [, args] = launch.mock.calls[0]
  expect(args[args.indexOf('--image-max-tokens') + 1]).toBe('512')
  expect(args).not.toContain('--image-min-tokens')
  await server.stop()
  for (const options of [{ imageMaxTokens: 512 }, { projectorPath, imageMaxTokens: '--flag' }]) {
    const invalid = fixture(options)
    await expect(invalid.start()).rejects.toThrow()
    expect(invalid.launch).not.toHaveBeenCalled()
  }
})

test.each([
  [4096, false, /vision support/],
  [4096, 'true', /vision support/],
  [4096, undefined, /vision support/],
  [8192, true, /4,096-token context window/],
  [undefined, true, /4,096-token context window/],
])('closes a 4096-token vision load reporting n_ctx %j and vision %j', async (n_ctx, vision, error) => {
  const props = Response.json({ default_generation_settings: { n_ctx }, modalities: { vision } })
  const { start, launch, child } = fixture({ projectorPath, props })
  await expect(start()).rejects.toThrow(error)
  expect(launch).toHaveBeenCalledOnce()
  expect(child.kill).toHaveBeenCalledOnce()
})

test.each([null, '', 'relative.gguf', 'https://example.com/mmproj.gguf'])(
  'rejects an invalid projector path %j without starting a text server', async projectorPath => {
    const { start, launch } = fixture({ projectorPath })
    await expect(start()).rejects.toThrow(/Could not start/)
    expect(launch).not.toHaveBeenCalled()
  })

test.each(['cpu', 'cuda'])('cancels a %s vision load during the capability check', async backend => {
  const props = Response.json({ default_generation_settings: { n_ctx: 4096 }, modalities: { vision: true } })
  const { start, controller, child } = fixture({ backend, projectorPath, props })
  const read = props.json.bind(props)
  props.json = async () => {
    controller.abort()
    return read()
  }
  await expect(start()).rejects.toThrow(/cancelled/)
  expect(child.kill).toHaveBeenCalledOnce()
})

test.each([0, -1, 12288, 32768, '8192', null])('rejects unsupported context %j before launch', async contextSize => {
  const { start, launch } = fixture({ contextSize })
  await expect(start()).rejects.toThrow()
  expect(launch).not.toHaveBeenCalled()
})

test.each([
  ['reduced', Response.json({ default_generation_settings: { n_ctx: 4096 } })],
  ['missing', Response.json({})],
  ['non-numeric', Response.json({ default_generation_settings: { n_ctx: '8192' } })],
  ['invalid', new Response('private details')],
  ['denied', new Response('private details', { status: 403 })],
])('closes the server without retrying for a %s context report', async (_kind, props) => {
  const { start, launch, child, fetchRequest } = fixture({ contextSize: 8192, props })
  await expect(start()).rejects.toThrow(/^Could not verify the local model's 8,192-token context window\.$/)
  expect(fetchRequest).toHaveBeenCalledTimes(4)
  expect(launch).toHaveBeenCalledOnce()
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

function chunk(delta, finish = null) {
  return 'data: ' + JSON.stringify({ choices: [{ delta, finish_reason: finish }] }) + '\r\n\r\n'
}

function turn() {
  const controller = new AbortController()
  return { controller, signal: controller.signal, onDelta: vi.fn(), messages: [{ role: 'user', content: 'Hi' }] }
}

function askFollowUp() {
  const messages = [
    { role: 'system', content: 'Answer briefly.' },
    { role: 'user', content: '東京で会いましょう。' },
    { role: 'assistant', content: 'はい！' },
    { role: 'user', content: 'Où allons-nous ? 🗼' },
  ]
  return { ...turn(), budgetContext: true, messages }
}

test.each([
  [4096, 3584, 512],
  [8192, 7680, 512],
  [16384, 15872, 512],
  [16384, 15166, 1218],
])('uses the %i-token window and %i input tokens to allow %i reply tokens', async (contextSize, count, remaining) => {
  const { start, fetchRequest } = fixture({ contextSize })
  const server = await start()
  const [endpoint, ready] = fetchRequest.mock.calls[2]
  const input = askFollowUp()
  fetchRequest.mockClear().mockResolvedValueOnce(Response.json({ input_tokens: count }))
    .mockResolvedValueOnce(new Response(chunk({ content: 'Tokyo' }, 'stop') + 'data: [DONE]'))
  expect(await server.chat(input)).toEqual({ reply: 'Tokyo' })
  expect(input.onDelta).toHaveBeenCalledExactlyOnceWith('Tokyo')
  expect(fetchRequest).toHaveBeenCalledTimes(2)
  const [[countUrl, check], [replyUrl, reply]] = fetchRequest.mock.calls
  expect(countUrl).toBe(endpoint + '/input_tokens')
  expect(replyUrl).toBe(endpoint)
  expect(check).toMatchObject({ method: 'POST', redirect: 'error', headers: ready.headers })
  expect(check.signal).not.toBe(ready.signal)
  expect(reply.signal).toBe(check.signal)
  const payload = JSON.parse(check.body)
  expect(payload).toEqual({
    messages: input.messages, model: 'local', stream: true, stream_options: { include_usage: true },
    chat_template_kwargs: { enable_thinking: false },
  })
  expect(JSON.parse(reply.body)).toEqual({ ...payload, max_tokens: remaining })
  await server.stop()
})

test.each([3584, 3585])('keeps optional profile data only when %i input tokens leave room for a reply', async count => {
  const { start, fetchRequest } = fixture()
  const server = await start()
  const input = askFollowUp()
  const original = structuredClone(input.messages)
  input.baseSystem = original[0].content
  input.messages[0].content += '\nPreferred name: Robin'
  const personalized = structuredClone(input.messages)
  fetchRequest.mockClear().mockResolvedValueOnce(Response.json({ input_tokens: count }))
  if (count > 3584) fetchRequest.mockResolvedValueOnce(Response.json({ input_tokens: 3584 }))
  fetchRequest.mockResolvedValueOnce(new Response(chunk({ content: 'Tokyo' }, 'stop') + 'data: [DONE]'))
  expect(await server.chat(input)).toEqual({ reply: 'Tokyo' })
  const calls = fetchRequest.mock.calls
  expect(calls.map(([url]) => url.split('/').at(-1))).toEqual(count > 3584
    ? ['input_tokens', 'input_tokens', 'completions']
    : ['input_tokens', 'completions'])
  const bodies = calls.map(([, options]) => JSON.parse(options.body))
  expect(bodies[0].messages).toEqual(personalized)
  expect(bodies.at(-2).messages).toEqual(count > 3584 ? original : personalized)
  expect(bodies.at(-1)).toEqual({ ...bodies.at(-2), max_tokens: 512 })
  expect(bodies.at(-1)).not.toHaveProperty('baseSystem')
  await server.stop()
})

test('counts the same file text, labels and question it generates from, leaving 512 reply tokens', async () => {
  const { start, fetchRequest } = fixture()
  const server = await start()
  const input = { ...askFollowUp(), hasFiles: true }
  const files = [
    { name: 'note.txt', text: '東京 🗼' },
    { name: 'map.pdf', text: '[PDF page 1]\nJapan' },
    { name: 'trip.docx', text: '[DOCX body]\nTravel plans' },
  ]
  input.messages.at(-1).content = 'Attached files\n' + JSON.stringify(files) + '\n\nUser request\nWhere?'
  fetchRequest.mockClear().mockResolvedValueOnce(Response.json({ input_tokens: 3584 }))
    .mockResolvedValueOnce(new Response(chunk({ content: 'Tokyo' }, 'stop') + 'data: [DONE]'))
  expect(await server.chat(input)).toEqual({ reply: 'Tokyo' })
  const [count, reply] = fetchRequest.mock.calls.map(([, options]) => JSON.parse(options.body))
  expect(count.messages).toEqual(input.messages)
  expect(count).not.toHaveProperty('hasFiles')
  expect(reply).toEqual({ ...count, max_tokens: 512 })
  await server.stop()
})

function imageTurn(multiple) {
  const input = multiple ? askFollowUp() : turn()
  const content = [{ type: 'image_url', image_url: { url: 'data:image/png;base64,UE5H' } }]
  if (multiple) content.push({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,SlBFRw==' } })
  content.push({ type: 'text', text: multiple ? 'Attached files\n[{"name":"note.txt","text":"Tokyo"}]\n\nCompare.' : 'Where?' })
  input.messages.at(-1).content = content
  return { ...input, budgetContext: true, hasFiles: true }
}

test.each([
  [4096, false], [8192, true], [16384, true],
])('counts the exact image payload at both sides of the %i-token boundary', async (contextSize, multiple) => {
  const props = Response.json({ default_generation_settings: { n_ctx: contextSize }, modalities: { vision: true } })
  const { start, fetchRequest } = fixture({ contextSize, projectorPath, props })
  const server = await start()
  const input = imageTurn(multiple)
  fetchRequest.mockClear().mockResolvedValueOnce(Response.json({ input_tokens: contextSize - 512 }))
    .mockResolvedValueOnce(new Response(chunk({ content: 'Tokyo' }, 'stop') + 'data: [DONE]'))
  expect(await server.chat(input)).toEqual({ reply: 'Tokyo' })
  expect(fetchRequest.mock.calls[0][0]).toBe(fetchRequest.mock.calls[1][0] + '/input_tokens')
  const [count, reply] = fetchRequest.mock.calls.map(([, options]) => JSON.parse(options.body))
  expect(count.messages).toEqual(input.messages)
  expect(reply).toEqual({ ...count, max_tokens: 512 })

  input.onDelta.mockClear()
  fetchRequest.mockClear().mockResolvedValueOnce(Response.json({ input_tokens: contextSize - 511 }))
  if (multiple) fetchRequest.mockResolvedValueOnce(Response.json({ input_tokens: contextSize - 512 }))
  expect((await server.chat(input)).error).toMatch(/files.*by at least 1 token\./)
  expect(input.onDelta).not.toHaveBeenCalled()
  expect(fetchRequest).toHaveBeenCalledTimes(multiple ? 2 : 1)
  expect(fetchRequest.mock.calls.every(([url]) => url.endsWith('/input_tokens'))).toBe(true)
  expect(JSON.parse(fetchRequest.mock.calls[0][1].body)).toEqual(count)
  if (multiple) {
    const minimal = JSON.parse(fetchRequest.mock.calls[1][1].body)
    expect(minimal.messages).toEqual([...input.messages.slice(0, -1), { role: 'user', content: '?' }])
    expect(JSON.stringify(minimal)).not.toMatch(/base64|note\.txt/)
  }
  await server.stop()
})

test('reports a full saved history when even removing the images cannot make a reply fit', async () => {
  const props = Response.json({ default_generation_settings: { n_ctx: 4096 }, modalities: { vision: true } })
  const { start, fetchRequest } = fixture({ projectorPath, props })
  const server = await start()
  const input = imageTurn(true)
  fetchRequest.mockClear().mockResolvedValueOnce(Response.json({ input_tokens: 5500 }))
    .mockResolvedValueOnce(Response.json({ input_tokens: 3585 }))
  expect((await server.chat(input)).error).toMatch(/saved history/)
  expect(fetchRequest).toHaveBeenCalledTimes(2)
  expect(fetchRequest.mock.calls.every(([url]) => url.endsWith('/input_tokens'))).toBe(true)
  expect(fetchRequest.mock.calls[1][1].body).not.toContain('base64')
  expect(input.onDelta).not.toHaveBeenCalled()
  await server.stop()
})

test('limits images to the current, budgeted request on a vision server', async () => {
  for (const vision of [false, true]) {
    const props = Response.json({ default_generation_settings: { n_ctx: 4096 }, modalities: { vision } })
    const { start, fetchRequest } = fixture(vision ? { projectorPath, props } : {})
    const server = await start()
    fetchRequest.mockClear()
    const input = imageTurn(true)
    if (vision) input.budgetContext = false
    expect(await server.chat(input)).toHaveProperty('error')
    input.budgetContext = true
    input.messages[1].content = input.messages.at(-1).content
    input.messages.at(-1).content = 'Recall?'
    expect(await server.chat(input)).toHaveProperty('error')
    expect(fetchRequest).not.toHaveBeenCalled()
    await server.stop()
  }
})

const fileWarning = 'Your message and files are too long for this chat. Remove files, choose a smaller file or shorten the text by at least 1,234 tokens.'

test.each([
  [undefined, fileWarning],
  [3584, fileWarning],
  [null, fileWarning + ' You can also start a new local chat.'],
  [3585, 'The saved history leaves too little room for a reply. Start a new local chat with the details you need.'],
])('distinguishes file overflow from history with a minimal follow-up count of %s', async (count, error) => {
  const { start, fetchRequest } = fixture()
  const server = await start()
  const input = { ...(count === undefined ? turn() : askFollowUp()), budgetContext: true, hasFiles: true }
  input.messages.at(-1).content = 'Attached files\n[{"name":"large.txt","text":"private"}]\n\nUser request\nSummary?'
  fetchRequest.mockClear().mockResolvedValueOnce(Response.json({ input_tokens: 4818 }))
  if (count !== undefined) fetchRequest.mockResolvedValueOnce(Response.json({ input_tokens: count }))
  expect(await server.chat(input)).toEqual({ error })
  expect(fetchRequest).toHaveBeenCalledTimes(count === undefined ? 1 : 2)
  expect(fetchRequest.mock.calls.every(([url]) => url.endsWith('/input_tokens'))).toBe(true)
  expect(JSON.parse(fetchRequest.mock.calls[0][1].body).messages).toEqual(input.messages)
  if (count !== undefined) {
    expect(JSON.parse(fetchRequest.mock.calls[1][1].body).messages).toEqual([
      ...input.messages.slice(0, -1), { role: 'user', content: '?' },
    ])
  }
  expect(input.onDelta).not.toHaveBeenCalled()
  await server.stop()
})

test.each([4096, 8192, 16384])('blocks the first Ask request short of reply space in %i tokens', async contextSize => {
  const { start, fetchRequest } = fixture({ contextSize })
  const server = await start()
  const input = { ...turn(), budgetContext: true, contextSize: 32768 }
  fetchRequest.mockClear().mockResolvedValueOnce(Response.json({ input_tokens: contextSize - 511 }))
  expect(await server.chat(input)).toEqual({
    error: 'Your message is too long for this chat. Shorten it by at least 1 token to leave room for a reply.',
  })
  expect(fetchRequest).toHaveBeenCalledOnce()
  expect(fetchRequest.mock.calls[0][0]).toMatch(/\/input_tokens$/)
  expect(input.onDelta).not.toHaveBeenCalled()
  await server.stop()
})

test.each([
  [3584, 'Your message is too long for this chat. Shorten it by at least 1,234 tokens to leave room for a reply.'],
  [3585, 'The saved history leaves too little room for a reply. Start a new local chat with the details you need.'],
])('distinguishes the message from saved history when a minimal follow-up needs %i tokens', async (count, error) => {
  const { start, fetchRequest } = fixture()
  const server = await start()
  const input = askFollowUp()
  const original = structuredClone(input.messages)
  fetchRequest.mockClear().mockResolvedValueOnce(Response.json({ input_tokens: 4818 }))
    .mockResolvedValueOnce(Response.json({ input_tokens: count }))
  expect(await server.chat(input)).toEqual({ error })
  expect(input.onDelta).not.toHaveBeenCalled()
  expect(input.messages).toEqual(original)
  expect(fetchRequest).toHaveBeenCalledTimes(2)
  const [[url, full], [checkUrl, check]] = fetchRequest.mock.calls
  expect(url).toMatch(/\/input_tokens$/)
  expect(checkUrl).toBe(url)
  expect(check).toMatchObject({ method: 'POST', redirect: 'error', headers: full.headers })
  expect(check.signal).toBe(full.signal)
  const payload = JSON.parse(full.body)
  expect(payload.messages).toEqual(original)
  expect(JSON.parse(check.body)).toEqual({
    ...payload, messages: [...original.slice(0, -1), { role: 'user', content: '?' }],
  })
  await server.stop()
})

test.each(['invalid', 'unavailable', 'cancelled'])('stops safely when the history check is %s', async cause => {
  const { start, fetchRequest } = fixture()
  const server = await start()
  const input = askFollowUp()
  fetchRequest.mockClear().mockResolvedValueOnce(Response.json({ input_tokens: 4000 }))
    .mockImplementationOnce(async () => {
      if (cause === 'unavailable') throw new Error('private')
      if (cause === 'invalid') return Response.json({ input_tokens: '1' })
      input.controller.abort()
      return Response.json({ input_tokens: 1 })
    })
  const result = await server.chat(input)
  expect(result.error).toMatch(cause === 'cancelled' ? /did not finish/ : /Shorten your message or start a new chat/)
  expect(result.error).not.toContain('private')
  expect(result.reply).toBeUndefined()
  expect(fetchRequest.mock.calls.map(([url]) => url.split('/').at(-1))).toEqual(['input_tokens', 'input_tokens'])
  expect(input.onDelta).not.toHaveBeenCalled()
  await server.stop()
})

test.each(['count', 'generation'])('checks history after a context rejection during %s without retrying', async stage => {
  const { start, fetchRequest } = fixture()
  const server = await start()
  const input = askFollowUp()
  fetchRequest.mockClear()
  if (stage === 'generation') fetchRequest.mockResolvedValueOnce(Response.json({ input_tokens: 3400 }))
  const error = { type: 'exceed_context_size_error', message: 'private' }
  fetchRequest.mockResolvedValueOnce(Response.json({ error }, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ input_tokens: 3000 }))
  expect(await server.chat(input)).toEqual({
    error: 'Your message is too long for this chat. Shorten it to leave room for a reply.',
  })
  const calls = fetchRequest.mock.calls.map(([url]) => url.split('/').at(-1))
  expect(calls).toEqual(stage === 'generation' ? ['input_tokens', 'completions', 'input_tokens'] : ['input_tokens', 'input_tokens'])
  expect(input.onDelta).not.toHaveBeenCalled()
  await server.stop()
})

test.each(['length', 'context error'])('discards a partial Ask reply cut off by %s without resending', async cause => {
  const { start, fetchRequest } = fixture()
  const server = await start()
  const input = askFollowUp()
  const end = cause === 'length' ? chunk({}, 'length')
    : 'data: {"error":{"type":"exceed_context_size_error","message":"private"}}\n\n'
  fetchRequest.mockClear().mockResolvedValueOnce(Response.json({ input_tokens: 3584 }))
    .mockResolvedValueOnce(new Response(chunk({ content: 'partial' }) + end + 'data: [DONE]'))
  expect(await server.chat(input)).toEqual({
    error: 'The reply reached the model’s context limit and wasn’t saved. Ask for a shorter answer or one part at a time.',
  })
  expect(input.onDelta).toHaveBeenCalledExactlyOnceWith('partial')
  expect(fetchRequest).toHaveBeenCalledTimes(2)
  await server.stop()
})

test('rejects invalid or failed counts without retrying, generating or exposing details', async () => {
  const { start, fetchRequest } = fixture()
  const server = await start()
  const input = { ...turn(), budgetContext: true }
  for (const response of [
    ...[undefined, '1', 0, -1, 2.5, 2 ** 53].map(input_tokens => Response.json({ input_tokens })),
    new Response('private'),
    Response.json({ input_tokens: 1 }, { status: 403 }),
    Response.json({ input_tokens: 1, error: { message: 'private' } }),
  ]) {
    fetchRequest.mockClear().mockResolvedValueOnce(response)
    expect((await server.chat(input)).error).toMatch(/^llama\.cpp did not finish the reply\./)
    expect(fetchRequest).toHaveBeenCalledOnce()
  }
  expect(input.onDelta).not.toHaveBeenCalled()
  await server.stop()
})

test.each(['Stop', 'exit'])('never generates when %s interrupts the Ask token check', async cause => {
  const { start, fetchRequest, child } = fixture()
  const server = await start()
  const input = { ...turn(), budgetContext: true }
  fetchRequest.mockClear().mockImplementationOnce(async () => {
    if (cause === 'Stop') input.controller.abort()
    else child.emit('close', 1)
    return Response.json({ input_tokens: 1 })
  })
  expect(await server.chat(input)).toHaveProperty('error')
  expect(fetchRequest).toHaveBeenCalledOnce()
  expect(fetchRequest.mock.calls[0][1].signal.aborted).toBe(true)
  expect(input.onDelta).not.toHaveBeenCalled()
  await server.stop()
})

test('uses the same private endpoint after startup and decodes split UTF-8, content and final timings', async () => {
  const { start, fetchRequest } = fixture({ timeoutMs: 25 })
  const server = await start()
  await delay(35)
  const input = { ...turn(), budgetContext: false }
  const bytes = new TextEncoder().encode(
    chunk({ reasoning_content: 'hidden' }) + chunk({ content: 'hé' }) + chunk({ content: 'llo' }) + chunk({}, 'stop') +
    'data: {"choices":[],"usage":{"completion_tokens":3},"timings":{"predicted_n":3,"predicted_ms":25.125}}\n\ndata: [DONE]\n\n')
  const cut = bytes.indexOf(0xc3) + 1
  const response = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(bytes.subarray(0, cut))
      controller.enqueue(bytes.subarray(cut))
      controller.close()
    },
  }))
  fetchRequest.mockResolvedValueOnce(response)
  expect(await server.chat(input)).toEqual({ reply: 'héllo', outputTokens: 3, generationNs: 25125000 })
  expect(input.onDelta.mock.calls).toEqual([['hé'], ['llo']])
  expect(fetchRequest).toHaveBeenCalledTimes(4)
  const [url, options] = fetchRequest.mock.calls[3]
  expect(url).toBe(fetchRequest.mock.calls[2][0])
  expect(options.headers).toEqual(fetchRequest.mock.calls[2][1].headers)
  expect(options.redirect).toBe('error')
  expect(JSON.parse(options.body)).toEqual({
    messages: input.messages, model: 'local', stream: true, stream_options: { include_usage: true },
    chat_template_kwargs: { enable_thinking: false },
  })
  await server.stop()
})

test('aborts a single request without unloading and cancels a later request on process exit', async () => {
  const { start, fetchRequest, child } = fixture()
  const server = await start()
  const input = turn()
  input.onDelta.mockImplementationOnce(() => input.controller.abort())
  fetchRequest.mockResolvedValueOnce(new Response(chunk({ content: 'first' }) + chunk({ content: 'late' }, 'stop') + 'data: [DONE]'))
  expect(await server.chat(input)).toHaveProperty('error')
  expect(input.onDelta.mock.calls).toEqual([['first']])
  expect(fetchRequest.mock.calls[3][1].signal.aborted).toBe(true)
  expect(child.kill).not.toHaveBeenCalled()
  fetchRequest.mockResolvedValueOnce(new Response(chunk({ content: 'ok' }, 'stop') + 'data: [DONE]'))
  expect(await server.chat(turn())).toEqual({ reply: 'ok' })
  fetchRequest.mockImplementationOnce(async (_url, { signal }) => new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new Error('private')))
  }))
  const pending = server.chat(turn())
  child.emit('close', 1)
  const result = await pending
  expect(result.error).not.toContain('private')
  await server.closed
})

test('discards incomplete streams, invalid tool output and context overflows without leaking model details', async () => {
  const { start, fetchRequest } = fixture()
  const server = await start()
  for (const stream of [
    chunk({ content: 'partial' }, 'stop'), chunk({ content: 'partial' }) + 'data: [DONE]',
    'data: invalid\n\n', chunk({ tool_calls: [{}] }, 'tool_calls') + 'data: [DONE]',
  ]) {
    fetchRequest.mockResolvedValueOnce(new Response(stream))
    expect(await server.chat(turn())).toHaveProperty('error')
  }
  for (const response of [
    Response.json({ error: { type: 'exceed_context_size_error', message: 'private' } }, { status: 400 }),
    new Response(chunk({ content: 'partial' }, 'length') + 'data: [DONE]'),
  ]) {
    fetchRequest.mockClear().mockResolvedValueOnce(response)
    expect(await server.chat({ ...askFollowUp(), budgetContext: false })).toEqual({
      error: 'This model cannot fit the conversation. Shorten your message or start a new chat.',
    })
    expect(fetchRequest).toHaveBeenCalledOnce()
  }
  await server.stop()
})
