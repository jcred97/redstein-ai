const { createHash, randomBytes, randomUUID } = require('node:crypto')
const { mkdir, readFile, writeFile } = require('node:fs/promises')
const { createServer } = require('node:http')
const { join } = require('node:path')
const { showCallback } = require('./chatgpt-callback.cjs')
const { verifyAccount } = require('./chatgpt-identity.cjs')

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

function createChatGPTSignIn({ directory, openExternal, timeoutMs = 300000, fetchImpl = fetch }) {
  let active
  let hostId
  let registration
  let session

  function account() {
    return session ? { ...session.account } : null
  }

  function start() {
    if (session) return Promise.resolve({ status: 'signed-in', account: account() })
    if (active) return Promise.resolve({ status: 'busy' })
    return new Promise(resolve => {
      const attempt = {
        state: randomValue(), nonce: randomValue(), verifier: randomValue(),
        clientId: registration, controller: new AbortController(), finish,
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
        resolve(session ? { status, account: account() } : { status })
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
        registration = clientId
        attempt.clientId = clientId
        try {
          const identity = await verifyAccount(attempt, code, fetchImpl)
          if (active !== attempt) return
          if (identity) session = identity
          finish(identity ? 'signed-in' : 'invalid')
        } catch {
          finish('error')
        }
      }

      server.on('error', () => finish('error'))
      hostId ??= installationId(directory).catch(error => {
        hostId = undefined
        throw error
      })
      hostId.then(id => {
        if (active !== attempt) return
        server.listen(0, '127.0.0.1', async () => {
          if (active !== attempt) return
          try {
            attempt.redirectUri = `http://127.0.0.1:${server.address().port}/auth/callback`
            await openExternal(authorizationUrl(attempt, id, attempt.redirectUri))
          } catch {
            finish('error')
          }
        })
      }).catch(() => finish('error'))
    })
  }

  return { start, account, cancel: () => active?.finish('cancelled') }
}

module.exports = { createChatGPTSignIn }
