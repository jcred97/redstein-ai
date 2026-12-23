import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { stat } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { checkLlamaBundle } from './llama-release.mjs'

const [resources, backend, model] = process.argv.slice(2)
if (process.platform !== 'win32' || process.arch !== 'x64') throw new Error('Requires Windows x64.')
if (!resources || !['cpu', 'cuda'].includes(backend) || !/^[a-z]:[\\/]/i.test(model ?? '')) {
  throw new Error('Usage: node scripts/check-llama.mjs <resources-directory> <cpu|cuda> <absolute-gguf-path>')
}
if (!(await stat(model)).isFile()) throw new Error('Choose a local GGUF file.')
await checkLlamaBundle(resolve(resources))

const host = '127.0.0.1'
async function checkPort(port) {
  const probe = createServer()
  probe.listen(port, host)
  await once(probe, 'listening')
  const assigned = probe.address().port
  probe.close()
  await once(probe, 'close')
  return assigned
}

const port = await checkPort(0)
const url = `http://${host}:${port}`
const key = randomBytes(32).toString('hex')
const cwd = resolve(resources, 'llama', backend)
const { SystemRoot, TEMP, TMP } = process.env
const child = spawn(join(cwd, 'llama-server.exe'), [
  '-m', model, '-a', 'smoke', '-ngl', backend === 'cuda' ? '99' : '0', '-np', '1', '-c', '4096',
  '--host', host, '--port', String(port), '--offline', '--no-ui', '--no-mmproj', '--reasoning', 'off', '-lv', '4',
], {
  cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
  env: { SystemRoot, WINDIR: SystemRoot, TEMP, TMP, LLAMA_API_KEY: key },
})
let cudaBuffer = false
let offloaded = false
for (const input of [child.stdout, child.stderr]) {
  createInterface({ input }).on('line', line => {
    if (/CUDA0\s+model buffer size/.test(line)) cudaBuffer = true
    if (/offloaded [1-9]\d*\/\d+ layers to GPU/.test(line)) offloaded = true
  })
}

const controller = new AbortController()
const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180000)])
const interrupt = () => controller.abort(new Error('Smoke test interrupted.'))
process.once('SIGINT', interrupt)
child.on('error', error => controller.abort(error))
const closed = new Promise(resolve => child.once('close', code => {
  controller.abort(new Error(`llama-server exited with code ${code}.`))
  resolve()
}))
async function request(path, options = {}) {
  return fetch(url + path, { redirect: 'error', signal, ...options })
}

try {
  while (true) {
    const health = await request('/health').catch(error => {
      if (error.cause?.code !== 'ECONNREFUSED') throw error
    })
    await health?.body.cancel()
    if (health?.ok) break
    await delay(200, undefined, { signal })
  }
  if (backend === 'cuda' && !(offloaded && cudaBuffer)) throw new Error('CUDA offload was not confirmed.')
  const path = '/v1/chat/completions'
  const denied = await request(path, { method: 'POST', body: '{}' })
  await denied.body.cancel()
  if (denied.status !== 401) throw new Error('Expected authentication to be required.')
  const response = await request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: 'smoke', temperature: 0, stream: true, max_tokens: 16,
      messages: [{ role: 'user', content: 'Reply with only the word READY.' }],
    }),
  })
  if (!response.ok) throw new Error(`Chat check failed with HTTP ${response.status}.`)
  let text = ''
  let stopped = false
  let done = false
  for (const line of (await response.text()).split('\n')) {
    if (!line.startsWith('data:')) continue
    const data = line.slice(5).trim()
    if (data === '[DONE]') {
      done = true
      break
    }
    const choice = JSON.parse(data).choices?.[0]
    text += choice?.delta?.content ?? ''
    if (choice?.finish_reason === 'stop') stopped = true
  }
  if (!done || !stopped || text.trim() !== 'READY') throw new Error('Unexpected model reply or incomplete stream.')
} finally {
  if (child.exitCode === null) child.kill()
  await closed
  process.off('SIGINT', interrupt)
  await checkPort(port)
}
console.log(`Verified ${backend} inference, authentication, streaming and shutdown.`)
