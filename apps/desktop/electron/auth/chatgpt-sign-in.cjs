const { createHash, randomBytes, randomUUID } = require('node:crypto')
const { mkdir, readFile, writeFile } = require('node:fs/promises')
const { createServer } = require('node:http')
const { join } = require('node:path')
const { showCallback } = require('./chatgpt-callback.cjs')
const { verifyAccount, validSession, refreshSession } = require('./chatgpt-identity.cjs')
const { fetchChatGPTModels, displayCodexModels } = require('./chatgpt-models.cjs')
const { fetchChatGPTResponse } = require('./chatgpt-response.cjs')

async function installationId(directory) {
  const file = join(directory, 'chatgpt-host-id')
  try {
    const id = await readFile(file, 'utf8')
    if (!/^urn:uuid:[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(id)) {
      throw new Error('Invalid installation ID')
    }
    return id
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  await mkdir(directory, { recursive: true })
  const id = 'urn:uuid:' + randomUUID()
  await writeFile(file, id, { flag: 'wx', mode: 0o600 })
  return id
}

function randomValue() {
  return randomBytes(32).toString('base64url')
}

function authorizationUrl(attempt, hostId, redirectUri) {
  const url = new URL('https://auth.openai.com/api/accounts/authorize')
  url.search = new URLSearchParams({
    client_id: attempt.clientId || 'dynamic_agent_client',
    ext_agent_host_id: hostId,
    response_type: 'code',
    redirect_uri: redirectUri,
    scope: 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct',
    resource: 'https://api.openai.com/v1',
    state: attempt.state,
    nonce: attempt.nonce,
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(attempt.verifier).digest('base64url'),
  }).toString()
  if (!attempt.clientId) url.searchParams.set('agent_name_hint', 'Redstein')
  return url.href
}

function createChatGPTSignIn({ directory, storage, openExternal, timeoutMs = 300000, fetchImpl = fetch }) {
  let active
  let hostId
  let registration
  let registrationSaved = false
  let session
  let pendingRefresh
  let pendingDisconnect
  let catalog
  let codexCatalog
  let pendingCodexCatalog
  let onCatalogExpired
  let sessionRequests = new AbortController()
  let preferenceQueue = Promise.resolve()
  let storageError = false
  const ready = restore()

  async function restore() {
    try {
      const saved = await storage.load()
      if (saved === null) return
      const id = await readFile(join(directory, 'chatgpt-host-id'), 'utf8')
      if (!validSession(saved, id)) throw new Error('Invalid saved connection')
      session = saved
      registration = saved.clientId
    } catch {
      storageError = true
    }
  }

  function displayAccount() {
    return { name: session.name, email: session.email, planAccess: session.scopes.includes('chatgpt.tokens.use.direct') }
  }

  function invalidateSessionRequests() {
    sessionRequests.abort()
    sessionRequests = new AbortController()
    catalog?.controller.abort()
    catalog = undefined
    codexCatalog = undefined
    pendingCodexCatalog = undefined
  }

  async function readCodexCatalog(load, plan, stale, refresh = false) {
    if (pendingCodexCatalog) return pendingCodexCatalog
    if (codexCatalog && !refresh) return { status: 'success', models: codexCatalog.models }
    const previous = codexCatalog
    codexCatalog = undefined
    const request = load(plan).then(({ status, models }) => {
      if (stale()) return { status: 'unauthorized' }
      if (status === 'busy') codexCatalog = previous
      if (status !== 'success') return { status }
      const rows = displayCodexModels(models)
      if (!rows) return { status: 'invalid' }
      const priorityIds = new Set(models.filter(item => item.fastTier === 'priority').map(item => item.id))
      codexCatalog = { models: rows, priorityIds }
      return { status, models: rows }
    }).finally(() => {
      if (pendingCodexCatalog === request) pendingCodexCatalog = undefined
    })
    pendingCodexCatalog = request
    return request
  }

  async function withCodexAccess(run, { includeModels = false, refresh = false, turn, loadModels } = {}) {
    const unauthorized = { status: 'unauthorized' }
    const current = await account()
    if (current?.status === 'storage-error') return { status: 'failed' }
    const owner = session
    if (!current?.planAccess || !owner?.scopes.includes('chatgpt.tokens.use.direct') || pendingDisconnect) {
      return unauthorized
    }
    const remaining = owner.expiresAt - Date.now()
    if (remaining <= 0) return unauthorized
    const expiry = new AbortController()
    const timer = setTimeout(() => expiry.abort(), Math.min(remaining, 2147483647))
    const signal = AbortSignal.any([sessionRequests.signal, expiry.signal])
    function stale() {
      return signal.aborted || pendingDisconnect || storageError || owner !== session || owner.expiresAt <= Date.now()
    }
    try {
      const plan = { accessToken: owner.accessToken, signal }
      if (turn) {
        const preference = await modelPreference(undefined, 'codex')
        if (stale() || preference.accountKey !== turn.accountKey) return unauthorized
        if (!codexCatalog && loadModels) {
          const result = await readCodexCatalog(loadModels, plan, stale)
          if (stale()) return unauthorized
          if (result.status !== 'success') return { status: result.status }
        }
        const selected = codexCatalog?.models.find(item => item.model === turn.model)
        if (!selected || (turn.effort !== undefined && !selected.reasoningEfforts?.includes(turn.effort)) ||
            (turn.speed !== undefined && !selected.speeds?.includes(turn.speed))) {
          return { status: 'invalid' }
        }
        const serviceTier = turn.speed === 'fast' && codexCatalog.priorityIds.has(selected.id)
          ? 'priority' : turn.speed
        const { status, text, threadId, outputTokens } = await run(plan, serviceTier)
        if (stale()) return unauthorized
        if (status !== 'success') return { status }
        return { status, text, threadId, ...(Number.isSafeInteger(outputTokens) && outputTokens >= 0 && { outputTokens }) }
      }
      if (includeModels) {
        const result = await readCodexCatalog(run, plan, stale, refresh)
        return stale() ? unauthorized : result
      }
      const { status } = await run(plan)
      return stale() ? unauthorized : { status }
    } catch {
      return stale() ? unauthorized : { status: 'failed' }
    } finally {
      clearTimeout(timer)
    }
  }

  async function listModels(refresh = false) {
    const current = await account()
    if (!current?.planAccess || !session || pendingDisconnect || session.expiresAt <= Date.now()) {
      return { error: 'ChatGPT plan access is unavailable.' }
    }
    if (catalog && (!refresh || catalog.pending)) return catalog.result
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    const request = { controller, pending: true }
    catalog = request
    request.result = fetchChatGPTModels(session.accessToken, fetchImpl, signal).then(models => {
      signal.throwIfAborted()
      if (catalog !== request || session.expiresAt <= Date.now()) throw new Error('Session changed')
      request.pending = false
      request.models = models
      return { models }
    }).catch(() => {
      if (catalog === request) catalog = undefined
      return { error: 'Could not load ChatGPT models. Try again.' }
    })
    return request.result
  }

  async function modelPreference(change, mode = 'chat') {
    const current = await account()
    if (!current?.planAccess || !session || pendingDisconnect) throw new Error('Plan unavailable')
    const owner = session
    const codex = mode === 'codex'
    const source = codex ? codexCatalog : catalog
    function checkCurrent() {
      if (session !== owner || pendingDisconnect || storageError || owner.expiresAt <= Date.now() ||
          (change && source !== (codex ? codexCatalog : catalog))) throw new Error('ChatGPT connection changed')
    }

    const operation = preferenceQueue.then(async () => {
      checkCurrent()
      const records = await storage.preferences.load() ?? {}
      const id = JSON.stringify([owner.issuer, owner.subject])
      const entry = records[id] ?? { accountKey: randomUUID(), model: null }
      if (change && (change.accountKey !== entry.accountKey || !source)) throw new Error('Invalid model preference')
      if (change && codex) {
        const selected = source.models.find(item => item.model === change.model)
        if (!selected) throw new Error('Unavailable Codex model')
        if (change.effort !== undefined) {
          if (!selected.reasoningEfforts?.includes(change.effort)) throw new Error('Unavailable effort')
          entry.codexEfforts = { ...entry.codexEfforts, [change.model]: change.effort }
        }
        entry.codexModel = change.model
      } else if (change) {
        const { models } = await source.result
        const model = models?.find(item => item.slug === change.model)
        if (!model) throw new Error('Unavailable model')
        if (change.effort !== undefined) {
          if (!model.reasoningEfforts?.includes(change.effort)) throw new Error('Unavailable effort')
          entry.efforts = { ...entry.efforts, [model.slug]: change.effort }
        }
        entry.model = change.model
      }
      checkCurrent()
      if (change || !records[id]) {
        records[id] = entry
        await storage.preferences.save(records, undefined, checkCurrent)
      }
      checkCurrent()
      if (codex) return {
        accountKey: entry.accountKey, model: entry.codexModel ?? null,
        ...(entry.codexEfforts && { efforts: entry.codexEfforts }),
        ...(!change && codexCatalog && { models: codexCatalog.models }),
      }
      const preference = { accountKey: entry.accountKey, model: entry.model }
      if (entry.efforts) preference.efforts = entry.efforts
      return preference
    })
    preferenceQueue = operation.catch(() => {})
    return operation
  }

  async function requestText(input, { signal: callerSignal, onDelta, history, images } = {}) {
    const { accountKey, model, effort, speed, prompt } = input ?? {}
    if (typeof prompt !== 'string' || !prompt.trim() || typeof model !== 'string' || !model.trim() ||
        typeof accountKey !== 'string' || !accountKey) return { error: 'invalid-request' }
    try {
      const current = await account()
      if (!current?.planAccess) return { error: 'unauthorized' }
      const preference = await modelPreference()
      if (preference.accountKey !== accountKey) return { error: 'unauthorized' }
      const owner = session
      const signals = [sessionRequests.signal, AbortSignal.timeout(120000)]
      if (callerSignal) signals.push(callerSignal)
      const signal = AbortSignal.any(signals)
      signal.throwIfAborted()
      const { models } = await listModels()
      if (signal.aborted) return { error: signal.reason?.name === 'TimeoutError' ? 'timeout' : 'unavailable' }
      if (pendingDisconnect || !owner || owner !== session || owner.expiresAt <= Date.now()) {
        return { error: 'unauthorized' }
      }
      if (!models) return { error: 'catalog-unavailable' }
      const selected = models.find(item => item.slug === model)
      if (!selected) return { error: 'model-unavailable' }
      if (images?.length && selected.supportsImages === false) return { error: 'image-unavailable' }
      if (effort !== undefined && !selected.reasoningEfforts?.includes(effort)) {
        return { error: 'effort-unavailable' }
      }
      if (speed !== undefined && !selected.speeds?.includes(speed)) return { error: 'speed-unavailable' }
      const requestedTier = speed === 'fast' ? selected.fastTier ?? 'fast' : speed
      const serviceTier = requestedTier ?? (selected.speeds?.length ? 'default' : undefined)
      const result = await fetchChatGPTResponse(owner.accessToken, {
        model, effort, serviceTier, prompt, history, images,
      }, fetchImpl, signal, onDelta)
      if (owner !== session || pendingDisconnect || signal.aborted) {
        return { error: signal.reason?.name === 'TimeoutError' ? 'timeout' : 'unavailable' }
      }
      if (result.error === 'model-unavailable' && catalog?.models === models) catalog = undefined
      return result
    } catch {
      return { error: 'unavailable' }
    }
  }

  async function renewAccount() {
    let renewed
    try {
      renewed = await refreshSession(session, fetchImpl)
    } catch {
      return { status: 'expired' }
    }
    if (!renewed) {
      session = { ...session, refreshToken: null }
      return { status: 'expired' }
    }
    try {
      await storage.save(renewed)
    } catch {
      storageError = true
      return { status: 'storage-error' }
    }
    session = renewed
    return displayAccount()
  }

  async function account() {
    await ready
    if (pendingDisconnect) await pendingDisconnect
    if (storageError) return { status: 'storage-error' }
    if (!session) return null
    if (session.expiresAt > Date.now()) return displayAccount()
    const hadCatalog = !!codexCatalog
    invalidateSessionRequests()
    if (hadCatalog) onCatalogExpired?.()
    if (pendingRefresh) return pendingRefresh
    if (active || !session.refreshToken) return { status: 'expired' }
    pendingRefresh = renewAccount().finally(() => { pendingRefresh = undefined })
    return pendingRefresh
  }

  async function removeSession() {
    invalidateSessionRequests()
    active?.finish('cancelled')
    await ready
    if (pendingRefresh) await pendingRefresh
    if (session && !registrationSaved) {
      try {
        await storage.registration.save({ hostId: session.hostId, clientId: session.clientId })
        registrationSaved = true
      } catch {
        // A failed migration must never prevent removal of the user's tokens.
      }
    }
    try {
      await storage.remove()
    } catch {
      return { status: 'storage-error' }
    }
    session = undefined
    storageError = false
    return { status: 'disconnected' }
  }

  function disconnect() {
    pendingDisconnect ??= removeSession().finally(() => { pendingDisconnect = undefined })
    return pendingDisconnect
  }

  function start() {
    if (active || pendingDisconnect) return Promise.resolve({ status: 'busy' })
    return new Promise(resolve => {
      const attempt = {
        state: randomValue(), nonce: randomValue(), verifier: randomValue(),
        controller: new AbortController(), finish,
      }
      active = attempt
      const server = createServer(handleCallback)
      const timer = setTimeout(() => finish('timeout'), timeoutMs)

      function finish(status) {
        if (active !== attempt) return
        active = undefined
        clearTimeout(timer)
        attempt.controller.abort()
        server.close()
        if (attempt.response) showCallback(attempt.response, status)
        resolve(status === 'signed-in' ? { status, account: displayAccount() } : { status })
      }

      async function handleCallback(request, response) {
        response.setHeader('Cache-Control', 'no-store')
        response.setHeader('Content-Type', 'text/plain; charset=utf-8')
        response.setHeader('Connection', 'close')
        if (request.method !== 'GET' || !request.url.startsWith('/auth/callback?')) {
          response.writeHead(404).end()
          return
        }
        const params = new URLSearchParams(request.url.slice(request.url.indexOf('?') + 1))
        if (active !== attempt || attempt.response || params.getAll('state').length !== 1 ||
            params.get('state') !== attempt.state) {
          showCallback(response, 'invalid', 400)
          return
        }
        attempt.response = response
        if (params.has('error')) {
          finish(params.get('error') === 'access_denied' ? 'denied' : 'error')
          return
        }
        const code = params.get('code')
        const clientId = params.get('client_id') ?? attempt.clientId
        if (params.getAll('code').length !== 1 || !code.trim() || params.getAll('client_id').length > 1 ||
            !clientId?.trim() || clientId === 'dynamic_agent_client' ||
            (attempt.clientId && attempt.clientId !== clientId)) {
          finish('invalid')
          return
        }
        if (!registrationSaved) {
          try {
            await storage.registration.save({ hostId: attempt.hostId, clientId }, attempt.controller.signal)
          } catch {
            return finish('storage-error')
          }
          if (active !== attempt) return
          registrationSaved = true
        }
        registration = clientId
        attempt.clientId = clientId
        let identity
        try {
          identity = await verifyAccount(attempt, code, fetchImpl)
        } catch {
          finish('error')
          return
        }
        if (active !== attempt) return
        if (!validSession(identity, attempt.hostId) || identity.expiresAt <= Date.now() ||
            (session && session.subject !== identity.subject)) {
          finish('invalid')
          return
        }
        try {
          await storage.save(identity, attempt.controller.signal)
        } catch {
          finish('storage-error')
          return
        }
        if (active !== attempt) return
        invalidateSessionRequests()
        session = identity
        storageError = false
        finish('signed-in')
      }

      server.on('error', () => finish('error'))
      async function launch() {
        await ready
        if (pendingRefresh) await pendingRefresh
        if (active !== attempt) return
        if (session && session.expiresAt > Date.now()) return finish('signed-in')
        if (!await storage.available()) return finish('unavailable')
        if (active !== attempt) return
        hostId ??= installationId(directory).catch(error => {
          hostId = undefined
          throw error
        })
        const id = await hostId
        if (active !== attempt) return
        if (!registration) {
          try {
            const saved = await storage.registration.load()
            if (active !== attempt) return
            if (saved && saved.hostId === id) {
              if (typeof saved.clientId !== 'string' || !saved.clientId.trim() ||
                  saved.clientId === 'dynamic_agent_client') return finish('storage-error')
              registration = saved.clientId
              registrationSaved = true
            }
          } catch {
            return finish('storage-error')
          }
        }
        attempt.clientId = registration
        attempt.hostId = id
        server.listen(0, '127.0.0.1', async () => {
          if (active !== attempt) return
          try {
            attempt.redirectUri = `http://127.0.0.1:${server.address().port}/auth/callback`
            await openExternal(authorizationUrl(attempt, id, attempt.redirectUri))
          } catch {
            finish('error')
          }
        })
      }
      launch().catch(() => finish('error'))
    })
  }

  return {
    start, account, withCodexAccess, listModels, modelPreference, requestText, disconnect,
    onCodexCatalogExpired(listener) { onCatalogExpired = listener },
    cancel: () => active?.finish('cancelled'),
  }
}

module.exports = { createChatGPTSignIn }
