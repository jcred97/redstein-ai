const { spawn } = require('node:child_process')
const { mkdtemp, rm } = require('node:fs/promises')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { findCodexExecutable, findBundledCodex, matchesPinnedCli } = require('./executable.cjs')
const { createModelCatalog, modelListParams } = require('./models.cjs')
const { createTextTurn } = require('./turn.cjs')

const planProvider = {
  name: 'ChatGPT plan',
  base_url: 'https://api.openai.com/v1',
  env_key: 'ACCESS_TOKEN',
  wire_api: 'responses',
  requires_openai_auth: false,
  supports_websockets: false,
}

const apiProvider = {
  ...planProvider,
  name: 'Redstein OpenAI API',
  base_url: 'http://127.0.0.1:8000/api/desktop/codex-api/v1',
  request_max_retries: 0,
  stream_max_retries: 0,
}

function providerArguments(providerName, settings) {
  const args = ['-c', `model_provider="${providerName}"`]
  for (const [key, value] of Object.entries(settings)) {
    args.push('-c', `model_providers.${providerName}.${key}=${JSON.stringify(value)}`)
  }
  return args
}

function usesProvider(config, providerName, settings) {
  const provider = config?.model_providers?.[providerName]
  return config?.model_provider === providerName &&
    Object.entries(settings).every(([key, value]) => provider?.[key] === value)
}

function isolatedEnvironment(home) {
  const root = process.env.SystemRoot
  return {
    CODEX_HOME: home, HOME: home, USERPROFILE: home, APPDATA: home, LOCALAPPDATA: home,
    TEMP: home, TMP: home, SystemRoot: root, WINDIR: root, PATH: root ? join(root, 'System32') : '',
  }
}

function terminate(child, { retryMs = 2000, askRetry }) {
  const closed = new AbortController()
  let timer
  child.once('close', () => {
    clearTimeout(timer)
    closed.abort()
  })

  async function confirmRetry() {
    let retry = false
    try {
      retry = await askRetry(closed.signal)
    } catch {
      if (closed.signal.aborted) return
      console.error('Could not display the Codex shutdown warning. Retrying in 30 seconds.')
    }
    if (closed.signal.aborted) return
    if (retry) attempt(false)
    else timer = setTimeout(confirmRetry, 30000)
  }

  function attempt(first) {
    timer = setTimeout(first ? () => attempt(false) : confirmRetry, retryMs)
    try {
      child.kill(first ? 'SIGTERM' : 'SIGKILL')
    } catch {
      // Only close confirms termination, even when kill reports success.
    }
  }

  if (!child.stdin.writableEnded) child.stdin.end()
  if (!closed.signal.aborted) attempt(true)
}

function exchange(child, version, signal, timeoutMs, operation, turn, cleanup, providerName, settings) {
  return new Promise(resolve => {
    let buffer = ''
    let status
    let expectedId = 1
    const catalog = operation === 'models' ? createModelCatalog() : null
    let payload
    const remaining = () => (turn?.toolDeadline ?? Infinity) - Date.now()
    const timeout = setTimeout(() => fail('timeout'), Math.min(timeoutMs, remaining()))
    const abort = () => fail('failed')
    const exitStatus = turn ? 'interrupted' : 'failed'
    let closed = false
    const onError = () => { if (!closed) fail(exitStatus) }
    let toolQueue = Promise.resolve()
    let pendingTools = 0

    function active() {
      return !status && !closed && !signal.aborted && child.stdin.writable
    }

    function enqueue(toolCall) {
      pendingTools++
      toolQueue = toolQueue.then(async () => {
        if (!active()) return
        const reply = await toolCall(active)
        if (!active()) return
        const line = JSON.stringify(reply) + '\n'
        if (remaining() <= 0) return fail('timeout')
        if (!reply || !turn.toolActive()) return fail('blocked')
        pendingTools--
        child.stdin.write(line)
      }).catch(() => {
        if (!closed && !status) fail('failed')
      })
    }

    function requestPage(cursor) {
      expectedId++
      child.stdin.write(JSON.stringify({ id: expectedId, method: 'model/list', params: modelListParams(cursor) }) + '\n')
    }

    function fail(reason) {
      if (status && status !== 'success') return
      status = reason
      clearTimeout(timeout)
      terminate(child, cleanup)
    }

    child.once('close', code => {
      clearTimeout(timeout)
      closed = true
      signal.removeEventListener('abort', abort)
      if (!status || (status === 'success' && code !== 0)) status = exitStatus
      resolve(status === 'success' ? { status, ...payload } : { status })
    })
    child.on('error', onError)
    child.stdin.on('error', onError)
    child.stdout.on('error', onError)
    if (signal.aborted) return abort()
    signal.addEventListener('abort', abort, { once: true })
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', chunk => {
      if (status) return
      buffer += chunk
      if (buffer.length > (catalog || turn ? 512 * 1024 : 65536)) return fail('invalid')
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        if (status) return
        if (!line.trim()) continue
        let message
        try {
          message = JSON.parse(line)
        } catch {
          return fail('invalid')
        }
        if (turn && expectedId === 3) {
          if (remaining() <= 0) return fail('timeout')
          if (turn.toolDeadline !== undefined && !turn.toolActive()) return fail('blocked')
          if (!message || typeof message !== 'object') return fail('invalid')
          if (pendingTools && message.method === 'turn/completed') return fail('blocked')
          const outcome = turn.handle(message)
          if (!outcome) continue
          if (outcome.toolCall) {
            enqueue(outcome.toolCall)
            continue
          }
          if (outcome.request) {
            child.stdin.write(JSON.stringify(outcome.request) + '\n')
            continue
          }
          if (outcome.status !== 'success') return fail(outcome.status)
          payload = outcome
          status = 'success'
          child.stdin.end()
          return
        }
        if (typeof message?.method === 'string' && message.id === undefined) continue
        if (message?.id !== expectedId || message.method !== undefined) return fail('invalid')
        if (message.error) return fail('failed')
        if (expectedId === 1) {
          const agent = message.result?.userAgent
          if (typeof agent !== 'string' || !agent.trim()) return fail('invalid')
          child.stdin.write(JSON.stringify({ method: 'initialized', params: {} }) + '\n')
          if (operation !== 'local') {
            expectedId = 2
            child.stdin.write(JSON.stringify({ id: 2, method: 'config/read', params: { includeLayers: false } }) + '\n')
            continue
          }
        } else if (expectedId === 2) {
          if (!usesProvider(message.result?.config, providerName, settings)) return fail('invalid')
          if (turn) {
            expectedId = 3
            child.stdin.write(JSON.stringify(turn.start) + '\n')
            continue
          }
          if (catalog) {
            requestPage()
            continue
          }
        } else {
          const page = catalog.readPage(message.result)
          if (!page) return fail('invalid')
          if (page.cursor) {
            requestPage(page.cursor)
            continue
          }
          payload = { models: page.models }
        }
        status = 'success'
        child.stdin.end()
        return
      }
    })
    child.stdin.write(JSON.stringify({
      id: 1, method: 'initialize',
      params: { clientInfo: { name: 'Redstein', title: 'Redstein', version },
        capabilities: turn ? { experimentalApi: true } : undefined },
    }) + '\n')
  })
}

function createCodexServerCheck(options, { launch = spawn, timeoutMs, verify = matchesPinnedCli, retryMs, askRetry } = {}) {
  const lifetime = new AbortController()
  const pending = new Map()

  async function check(operation, plan, input) {
    const api = operation === 'turn' && plan.connection === 'openai-api'
    const providerName = api ? 'redstein_openai_api' : 'openai_chatgpt_plan'
    const turn = input && createTextTurn(input, providerName)
    const settings = api ? apiProvider : turn?.toolDeadline !== undefined
      ? { ...planProvider, request_max_retries: 0, stream_max_retries: 0 }
      : planProvider
    const signal = plan ? AbortSignal.any([lifetime.signal, plan.signal]) : lifetime.signal
    const executable = plan ? await findBundledCodex(options.resourcesPath) : await findCodexExecutable(options)
    if (plan && (!executable || !await verify(executable))) return { status: 'unverified' }
    if (!executable) return { status: 'missing' }
    const home = await mkdtemp(join(tmpdir(), 'redstein-codex-'))
    try {
      if (signal.aborted) return { status: 'failed' }
      if (turn?.toolDeadline <= Date.now()) return { status: 'timeout' }
      if (turn?.toolDeadline !== undefined && !turn.toolActive()) return { status: 'blocked' }
      const args = ['app-server', '--stdio']
      if (turn) args.push('-c', 'analytics.enabled=false')
      const env = isolatedEnvironment(home)
      if (plan) {
        args.push(...providerArguments(providerName, settings))
        env.ACCESS_TOKEN = plan.accessToken
      }
      const child = launch(executable, args, {
        cwd: home, env, windowsHide: true,
        stdio: ['pipe', 'pipe', 'ignore'],
      })
      const deadline = timeoutMs ?? (turn ? 120000 : operation === 'models' ? 30000 : 10000)
      return await exchange(child, options.version, signal, deadline, operation, turn, { retryMs, askRetry }, providerName, settings)
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 3 })
    }
  }

  function run(operation, plan, turn) {
    if (operation !== 'local' && (!plan?.accessToken?.trim() || !plan.signal || plan.signal.aborted)) {
      return Promise.resolve({ status: 'unauthorized' })
    }
    if (lifetime.signal.aborted) return Promise.resolve({ status: 'failed' })
    for (const active of pending.values()) {
      if (['local', 'plan'].includes(operation) || ['local', 'plan'].includes(active)) return Promise.resolve({ status: 'busy' })
    }
    const task = check(operation, plan, turn).catch(() => ({ status: 'failed' })).finally(() => pending.delete(task))
    pending.set(task, operation)
    return task
  }

  return {
    test: () => run('local'),
    testPlan: plan => run('plan', plan),
    listModels: plan => run('models', plan),
    sendTurn: (plan, input) => run('turn', plan, input),
    async stop() {
      lifetime.abort()
      await Promise.all(pending.keys())
    },
  }
}

module.exports = { createCodexServerCheck }
