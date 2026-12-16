const { createHash, randomBytes, randomUUID } = require('node:crypto')
const { mkdir, readFile, writeFile } = require('node:fs/promises')
const { createServer } = require('node:http')
const { join } = require('node:path')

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
    client_id: 'dynamic_agent_client',
    agent_name_hint: 'Redstein',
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
  return url.href
}

function createChatGPTSignIn({ directory, openExternal, timeoutMs = 300000 }) {
  let active
  let hostId

  function start() {
    if (active) return Promise.resolve({ status: 'busy' })
    return new Promise(resolve => {
      const attempt = { state: randomValue(), nonce: randomValue(), verifier: randomValue(), finish }
      active = attempt
      const server = createServer(handleCallback)
      const timer = setTimeout(() => finish('timeout'), timeoutMs)

      function finish(status) {
        if (active !== attempt) return
        active = undefined
        clearTimeout(timer)
        server.close()
        resolve({ status })
      }

      function handleCallback(request, response) {
        response.setHeader('Cache-Control', 'no-store')
        response.setHeader('Content-Type', 'text/plain; charset=utf-8')
        response.setHeader('Connection', 'close')
        if (request.method !== 'GET' || !request.url.startsWith('/auth/callback?')) {
          response.writeHead(404).end()
          return
        }
        const params = new URLSearchParams(request.url.slice(request.url.indexOf('?') + 1))
        if (active !== attempt || params.getAll('state').length !== 1 || params.get('state') !== attempt.state) {
          response.writeHead(400).end('Invalid or expired sign-in attempt.')
          return
        }
        let status = 'error'
        if (params.has('error')) {
          if (params.get('error') === 'access_denied') status = 'denied'
        } else if (params.get('code') && params.get('client_id') && params.get('client_id') !== 'dynamic_agent_client') {
          status = 'returned'
        }
        response.end('Redstein did not connect your account. Close this tab and return to Settings.')
        finish(status)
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
            const redirectUri = `http://127.0.0.1:${server.address().port}/auth/callback`
            await openExternal(authorizationUrl(attempt, id, redirectUri))
          } catch {
            finish('error')
          }
        })
      }).catch(() => finish('error'))
    })
  }

  return { start, cancel: () => active?.finish('cancelled') }
}

module.exports = { createChatGPTSignIn }
