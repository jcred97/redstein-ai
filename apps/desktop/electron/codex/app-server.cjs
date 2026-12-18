const { spawn } = require('node:child_process')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { findCodexExecutable, findBundledCodex, matchesPinnedCli } = require('./executable.cjs')

const providerName = 'openai_chatgpt_plan'
const planProvider = {
  name: 'ChatGPT plan',
  base_url: 'https://api.openai.com/v1',
  env_key: 'ACCESS_TOKEN',
  wire_api: 'responses',
  requires_openai_auth: false,
  supports_websockets: false,
}

function planArguments() {
  const args = ['-c', `model_provider="${providerName}"`]
  for (const [key, value] of Object.entries(planProvider)) {
    args.push('-c', `model_providers.${providerName}.${key}=${JSON.stringify(value)}`)
  }
  return args
}

function usesChatGPTPlan(config) {
  const provider = config?.model_providers?.[providerName]
  return config?.model_provider === providerName &&
    Object.entries(planProvider).every(([key, value]) => provider?.[key] === value)
}

function isolatedEnvironment(home) {
  const root = process.env.SystemRoot
  return {
    CODEX_HOME: home, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    TEMP: home, TMP: home, SystemRoot: root, WINDIR: root, PATH: root ? join(root, 'System32') : '',
  }
}

function initialize(child, version, signal, timeoutMs, checkPlan) {
  return new Promise(resolve => {
    let buffer = ''
    let status
    let expectedId = 1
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
        if (message?.id !== expectedId || message.method !== undefined) return fail('invalid')
        if (message.error) return fail('failed')
        if (expectedId === 1) {
          const agent = message.result?.userAgent
          if (typeof agent !== 'string' || !agent.trim()) return fail('invalid')
          child.stdin.write(JSON.stringify({ method: 'initialized', params: {} }) + '\n')
          if (checkPlan) {
            expectedId = 2
            child.stdin.write(JSON.stringify({ id: 2, method: 'config/read', params: { includeLayers: false } }) + '\n')
            continue
          }
        } else if (!usesChatGPTPlan(message.result?.config)) {
          return fail('invalid')
        }
        status = 'success'
        child.stdin.end()
        return
      }
    })
    child.stdin.write(JSON.stringify({
      id: 1, method: 'initialize',
      params: { clientInfo: { name: 'Redstein', title: 'Redstein', version } },
    }) + '\n')
  })
}

function createCodexServerCheck(options, { launch = spawn, timeoutMs = 10000, verify = matchesPinnedCli } = {}) {
  const lifetime = new AbortController()
  let pending

  async function check(plan) {
    const signal = plan ? AbortSignal.any([lifetime.signal, plan.signal]) : lifetime.signal
    const executable = plan ? await findBundledCodex(options.resourcesPath) : await findCodexExecutable(options)
    if (plan && (!executable || !await verify(executable))) return { status: 'unverified' }
    if (!executable) return { status: 'missing' }
    const home = await mkdtemp(join(tmpdir(), 'redstein-codex-'))
    try {
      if (signal.aborted) return { status: 'failed' }
      const args = ['app-server', '--stdio']
      const env = isolatedEnvironment(home)
      if (plan) {
        args.push(...planArguments())
        env.ACCESS_TOKEN = plan.accessToken
      }
      const child = launch(executable, args, {
        cwd: home, env, windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      })
      return await initialize(child, options.version, signal, timeoutMs, Boolean(plan))
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 3 })
    }
  }

  function run(plan) {
    if (lifetime.signal.aborted) return Promise.resolve({ status: 'failed' })
    if (pending) return Promise.resolve({ status: 'busy' })
    pending = check(plan).catch(() => ({ status: 'failed' })).finally(() => { pending = undefined })
    return pending
  }

  return {
    test: () => run(),
    testPlan(plan) {
      if (!plan?.accessToken?.trim() || !plan.signal || plan.signal.aborted) {
        return Promise.resolve({ status: 'unauthorized' })
      }
      return run(plan)
    },
    async stop() {
      lifetime.abort()
      await pending
    },
  }
}

module.exports = { createCodexServerCheck }
