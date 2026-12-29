const { spawn } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { once } = require('node:events')
const { createServer } = require('node:net')
const { dirname, isAbsolute } = require('node:path')
const { createInterface } = require('node:readline')
const { setTimeout: delay } = require('node:timers/promises')
const { streamChat } = require('./chat.cjs')
const { splitAllowance } = require('./memory.cjs')

const host = '127.0.0.1'
const MiB = 1024 ** 2
const splitArgs = [
  '--load-mode', 'none', '--no-repack', '--cache-ram', '0', '--no-warmup',
  '-t', '2', '-tb', '2', '--threads-http', '2', '--poll', '0', '--prio', '-1', '-b', '128', '-ub', '128',
]

class LocalServerError extends Error {}

async function availablePort() {
  const probe = createServer()
  probe.listen(0, host)
  await once(probe, 'listening')
  const port = probe.address().port
  await new Promise(resolve => probe.close(resolve))
  return port
}

function manageProcess(child, signal) {
  const ending = new AbortController()
  let retry
  const closed = new Promise(resolve => child.once('close', () => {
    clearTimeout(retry)
    signal.removeEventListener('abort', stop)
    ending.abort()
    resolve()
  }))

  function terminate() {
    retry = setTimeout(terminate, 2000)
    try {
      child.kill('SIGKILL')
    } catch {}
  }

  function stop() {
    if (!ending.signal.aborted) {
      ending.abort()
      terminate()
    }
    return closed
  }

  child.on('error', stop)
  signal.addEventListener('abort', stop, { once: true })
  return { stop, closed, ending: ending.signal }
}

function validateSplit(value, backend, contextSize) {
  if (value === undefined) return
  if (backend !== 'cuda' || contextSize !== 4096 || !value || typeof value !== 'object' || Array.isArray(value)) throw new Error()
  const { gpuLayers, totalLayers, cpuBytes, gpuBytes } = value
  if (![gpuLayers, totalLayers, cpuBytes, gpuBytes].every(n => Number.isSafeInteger(n) && n > 0)) throw new Error()
  if (gpuLayers >= totalLayers || totalLayers > 1025) throw new Error()
  return { gpuLayers, totalLayers, cpuBytes, gpuBytes }
}

function observeDevice(child, split) {
  let cudaBuffer = false
  let offloaded = false
  let mismatch = false
  let cpuBytes = 0
  let gpuBytes = 0
  for (const input of [child.stdout, child.stderr]) {
    const lines = createInterface({ input })
    lines.on('line', line => {
      if (!split) {
        if (/CUDA0\s+model buffer size/.test(line)) cudaBuffer = true
        if (/offloaded [1-9]\d*\/\d+ layers to GPU/.test(line)) offloaded = true
        return
      }
      const layers = line.match(/\boffloaded (\d+)\/(\d+) layers to GPU\b/)
      if (layers) {
        offloaded = true
        if (Number(layers[1]) !== split.gpuLayers || Number(layers[2]) !== split.totalLayers) mismatch = true
      }
      const buffer = line.match(/(?:^|\bload_tensors:)\s*(CPU|CUDA_Host|CUDA0)\s+model buffer size\s*=\s*(\d+(?:\.\d+)?)\s+MiB\b/)
      if (!buffer) return
      const bytes = Number(buffer[2]) * MiB
      if (buffer[1] === 'CUDA0') gpuBytes += bytes
      else cpuBytes += bytes
    })
    lines.on('error', () => lines.close())
  }
  if (!split) return () => cudaBuffer && offloaded
  return () => offloaded && !mismatch &&
    cpuBytes > 0 && cpuBytes <= split.cpuBytes + splitAllowance &&
    gpuBytes > 0 && gpuBytes <= split.gpuBytes + splitAllowance
}

async function waitForServer(request, signal) {
  while (true) {
    const health = await request('/health').catch(error => {
      if (error.cause?.code !== 'ECONNREFUSED') throw error
    })
    await health?.body?.cancel()
    if (health?.ok) return
    if (health && health.status !== 503) throw new Error()
    await delay(200, undefined, { signal })
  }
}

async function checkChat(request, key) {
  const endpoint = '/v1/chat/completions'
  const denied = await request(endpoint, { method: 'POST', body: '{}' })
  await denied.body?.cancel()
  if (denied.status !== 401) throw new Error()
  const reply = await request(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    body: JSON.stringify({
      model: 'local', temperature: 0, max_tokens: 16, stream: false,
      chat_template_kwargs: { enable_thinking: false },
      messages: [{ role: 'user', content: 'Reply with only the word READY.' }],
    }),
  })
  if (!reply.ok) {
    await reply.body?.cancel()
    throw new Error()
  }
  const message = (await reply.json()).choices?.[0]?.message
  if (typeof message?.content !== 'string' || !message.content.trim()) throw new Error()
}

async function checkCapabilities(request, key, contextSize) {
  const response = await request('/props', { method: 'GET', headers: { Authorization: 'Bearer ' + key } })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error()
  }
  const props = await response.json()
  if (props?.default_generation_settings?.n_ctx !== contextSize) throw new Error()
  return props.modalities?.vision === true
}

async function startServer({
  executable, path, backend, signal, gpuId, contextSize = 4096, projectorPath, imageMaxTokens, split: requestedSplit,
}, {
  launch = spawn, fetchRequest = fetch, getPort = availablePort, timeoutMs = 180000,
} = {}) {
  let server
  let failure = 'Could not start the local model server.'
  const timeout = AbortSignal.timeout(timeoutMs)
  try {
    signal.throwIfAborted()
    const vision = projectorPath !== undefined
    if (vision && (typeof projectorPath !== 'string' || !isAbsolute(projectorPath))) throw new Error()
    if (imageMaxTokens !== undefined && (!vision || !Number.isSafeInteger(imageMaxTokens) || imageMaxTokens < 1)) throw new Error()
    if (![4096, 8192, 16384].includes(contextSize)) throw new Error()
    if (backend !== 'cpu' && backend !== 'cuda') throw new Error()
    if (backend === 'cuda' && !/^GPU-[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(gpuId)) throw new Error()
    const split = validateSplit(requestedSplit, backend, contextSize)
    const port = await getPort()
    signal.throwIfAborted()
    const key = randomBytes(32).toString('hex')
    const { SystemRoot, TEMP, TMP } = process.env
    const cuda = backend === 'cuda'
    const child = launch(executable, [
      '-m', path, '-a', 'local', '-ngl', String(split?.gpuLayers ?? (cuda ? 99 : 0)), '-np', '1', '-c', String(contextSize),
      ...(contextSize > 4096 ? ['--cache-ram', '0'] : []),
      '--host', host, '--port', String(port), '--offline', '--no-ui',
      ...(vision ? ['--mmproj', projectorPath] : ['--no-mmproj']),
      ...(imageMaxTokens ? ['--image-max-tokens', String(imageMaxTokens)] : []),
      '--reasoning', 'off', '-lv', '4',
      ...(split ? splitArgs : []),
    ], {
      cwd: dirname(executable), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { SystemRoot, WINDIR: SystemRoot, TEMP, TMP, LLAMA_API_KEY: key, ...(cuda && { CUDA_VISIBLE_DEVICES: gpuId }) },
    })
    server = manageProcess(child, signal)
    const offloaded = observeDevice(child, split)
    const url = 'http://' + host + ':' + port
    const startup = AbortSignal.any([signal, timeout, server.ending])
    const request = (route, options) => {
      startup.throwIfAborted()
      return fetchRequest(url + route, { ...options, redirect: 'error', signal: startup })
    }
    await waitForServer(request, startup)
    startup.throwIfAborted()
    if (cuda && !offloaded()) {
      failure = split ? 'Could not confirm the requested CPU and NVIDIA GPU split.'
        : 'Could not confirm that the model loaded on the NVIDIA GPU.'
      throw new Error()
    }
    failure = 'The local model did not pass the authenticated chat check.'
    await checkChat(request, key)
    if (vision || split || contextSize > 4096) {
      failure = `Could not verify the local model's ${contextSize.toLocaleString('en-US')}-token context window.`
      const supportsVision = await checkCapabilities(request, key, contextSize)
      if (vision && !supportsVision) {
        failure = 'The local model server did not confirm vision support. Verify the projector in Local settings.'
        throw new Error()
      }
    }
    startup.throwIfAborted()
    const chat = turn => streamChat({ url, key, fetchRequest, ending: server.ending, contextSize, vision }, turn)
    return { stop: server.stop, closed: server.closed, chat, vision }
  } catch {
    await server?.stop()
    if (signal.aborted) throw new LocalServerError('Local model loading was cancelled.')
    if (timeout.aborted) throw new LocalServerError('The local model took too long to start.')
    throw new LocalServerError(failure)
  }
}

module.exports = { startServer, LocalServerError }
