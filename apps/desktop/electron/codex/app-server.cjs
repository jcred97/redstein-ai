const { spawn } = require('node:child_process')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { findCodexExecutable } = require('./executable.cjs')

function isolatedEnvironment(home) {
  const root = process.env.SystemRoot
  return {
    CODEX_HOME: home, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    TEMP: home, TMP: home, SystemRoot: root, WINDIR: root, PATH: root ? join(root, 'System32') : '',
  }
}

function initialize(child, version, signal, timeoutMs) {
  return new Promise(resolve => {
    let buffer = ''
    let status
    const timeout = setTimeout(() => fail('timeout'), timeoutMs)
    const abort = () => fail('failed')

    function fail(reason) {
      if (status && status !== 'success') return
      status = reason
      child.kill()
    }

    child.once('close', code => {
      clearTimeout(timeout)
      signal.removeEventListener('abort', abort)
      if (!status || (status === 'success' && code !== 0)) status = 'failed'
      resolve({ status })
    })
    child.on('error', abort)
    child.stdin.on('error', abort)
    child.stdout.on('error', abort)
    signal.addEventListener('abort', abort, { once: true })
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => {
      if (status) return
      buffer += chunk
      if (buffer.length > 65536) return fail('invalid')
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        if (!line.trim()) continue
        let message
        try {
          message = JSON.parse(line)
        } catch {
          return fail('invalid')
        }
        if (typeof message?.method === 'string' && message.id === undefined) continue
        if (message?.id !== 1 || message.method !== undefined) return fail('invalid')
        if (message.error) return fail('failed')
        const agent = message.result?.userAgent
        if (typeof agent !== 'string' || !agent.trim()) return fail('invalid')
        status = 'success'
        child.stdin.end(JSON.stringify({ method: 'initialized', params: {} }) + '\n')
        return
      }
    })
    child.stdin.write(JSON.stringify({
      id: 1, method: 'initialize',
      params: { clientInfo: { name: 'redstein', title: 'Redstein', version } },
    }) + '\n')
  })
}

function createCodexServerCheck(options, { launch = spawn, timeoutMs = 10000 } = {}) {
  const lifetime = new AbortController()
  let pending

  async function check() {
    const executable = await findCodexExecutable(options)
    if (!executable) return { status: 'missing' }
    const home = await mkdtemp(join(tmpdir(), 'redstein-codex-'))
    try {
      if (lifetime.signal.aborted) return { status: 'failed' }
      const child = launch(executable, ['app-server', '--stdio'], {
        cwd: home, env: isolatedEnvironment(home), windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      })
      return await initialize(child, options.version, lifetime.signal, timeoutMs)
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 3 })
    }
  }

  return {
    test() {
      if (lifetime.signal.aborted) return Promise.resolve({ status: 'failed' })
      if (pending) return Promise.resolve({ status: 'busy' })
      pending = check().catch(() => ({ status: 'failed' })).finally(() => { pending = undefined })
      return pending
    },
    async stop() {
      lifetime.abort()
      await pending
    },
  }
}

module.exports = { createCodexServerCheck }
