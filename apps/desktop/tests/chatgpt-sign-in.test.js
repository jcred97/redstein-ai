import { createHash, generateKeyPairSync, sign, webcrypto } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { get } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { showCallback } from '../electron/auth/chatgpt-callback.cjs'
import { refreshSession } from '../electron/auth/chatgpt-identity.cjs'
import { createChatGPTSignIn } from '../electron/auth/chatgpt-sign-in.cjs'

const approval = { client_id: 'oaiapp_test123', code: 'synthetic-code' }
const profile = { email: 'alex@example.com', name: 'Alex' }
const account = { ...profile, planAccess: true }
const issuer = 'https://auth.openai.com'
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'test-key', use: 'sig', alg: 'RS256' }

function signedIdentity(params, overrides, tamper = false) {
  const now = Math.floor(Date.now() / 1000)
  const claims = {
    iss: issuer, aud: approval.client_id, sub: 'test-user', nonce: params.get('nonce'),
    iat: now, exp: now + 600, ...profile, email_verified: true, ...overrides,
  }
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const data = encode({ alg: 'RS256', kid: jwk.kid }) + '.' + encode(claims)
  const signature = sign('sha256', Buffer.from(data), privateKey)
  if (tamper) signature[0] ^= 1
  return data + '.' + signature.toString('base64url')
}

function mockIdentity(fetchImpl, params, overrides = {}, tamper = false, tokenFields = {}) {
  const tokens = {
    id_token: signedIdentity(params, overrides, tamper),
    access_token: 'private-access', refresh_token: 'private-refresh', expires_in: 600,
    scope: 'openid chatgpt.tokens.use.direct resource.invoke',
    ...tokenFields,
  }
  fetchImpl.mockResolvedValueOnce(Response.json(tokens))
    .mockResolvedValueOnce(Response.json({ keys: [jwk] }))
}

function setupSignIn(timeoutMs) {
  vi.stubGlobal('crypto', webcrypto)
  const fetchImpl = vi.fn()
  vi.stubGlobal('fetch', fetchImpl)
  const directory = mkdtempSync(join(tmpdir(), 'redstein-sign-in-'))
  const openExternal = vi.fn(async () => {})
  let saved = null
  let registration = null
  const storage = {
    registration: {
      load: vi.fn(async () => registration),
      save: vi.fn(async value => { registration = structuredClone(value) }),
    },
    available: vi.fn(async () => true),
    load: vi.fn(async () => saved),
    save: vi.fn(async record => { saved = structuredClone(record) }),
    remove: vi.fn(async () => { saved = null }),
  }
  const instances = []
  function launch() {
    const signIn = createChatGPTSignIn({ directory, storage, openExternal, timeoutMs, fetchImpl })
    instances.push(signIn)
    return signIn
  }
  onTestFinished(() => {
    for (const instance of instances) instance.cancel()
    rmSync(directory, { recursive: true, force: true })
  })
  async function begin(signIn) {
    const count = openExternal.mock.calls.length
    const result = signIn.start()
    await vi.waitFor(() => expect(openExternal).toHaveBeenCalledTimes(count + 1))
    const url = new URL(openExternal.mock.calls[count][0])
    return { result, url, params: url.searchParams }
  }
  return { signIn: launch(), launch, begin, openExternal, fetchImpl, storage }
}

function callback(params, values) {
  const url = new URL(params.get('redirect_uri'))
  expect(url.protocol).toBe('http:')
  expect(url.hostname).toBe('127.0.0.1')
  expect(url.pathname).toBe('/auth/callback')
  expect(url.port).toMatch(/^\d+$/)
  url.search = new URLSearchParams({ state: params.get('state'), ...values }).toString()
  return new Promise((resolve, reject) => {
    get(url.href, { agent: false }, response => {
      let body = ''
      response.setEncoding('utf8')
      response.on('data', chunk => { body += chunk })
      response.on('end', () => resolve({ status: response.statusCode, body, headers: response.headers }))
    }).on('error', reject)
  })
}

test.each(['signed-in', 'denied', 'cancelled', 'timeout', 'invalid', 'error', 'storage-error'])(
  'the %s callback embeds the desktop logo in the page and browser tab', status => {
    const response = { writeHead: vi.fn(), end: vi.fn() }
    showCallback(response, status)
    const logo = 'data:image/svg+xml;base64,' + readFileSync('public/redstein.svg', 'base64')
    const page = new DOMParser().parseFromString(response.end.mock.calls[0][0], 'text/html')
    expect(page.querySelector('main img')?.getAttribute('src')).toBe(logo)
    expect(page.querySelector('link[rel="icon"]')?.getAttribute('href')).toBe(logo)
    const policy = response.writeHead.mock.calls[0][1]['Content-Security-Policy']
    expect(policy.split(';').map(rule => rule.trim())).toContain('img-src data:')
  },
)

test('sign-in keeps the installation ID across restarts and rotates OAuth values', async () => {
  const { signIn, begin, launch, openExternal } = setupSignIn()
  const { result, url, params } = await begin(signIn)
  expect(url.origin + url.pathname).toBe('https://auth.openai.com/api/accounts/authorize')
  expect(params.get('response_type')).toBe('code')
  expect(params.get('client_id')).toBe('dynamic_agent_client')
  expect(params.get('agent_name_hint')).toMatch(/^Redstein/)
  expect(params.get('ext_agent_host_id')).toMatch(/^urn:uuid:[\da-f-]{36}$/i)
  expect(params.get('resource')).toBe('https://api.openai.com/v1')
  expect(params.get('scope').split(' ').sort()).toEqual([
    'chatgpt.tokens.use.direct', 'email', 'offline_access', 'openid', 'profile', 'resource.invoke',
  ])
  expect(params.get('code_challenge_method')).toBe('S256')
  expect(params.get('code_challenge')).toMatch(/^[\w-]{43}$/)
  expect(params.has('code_verifier')).toBe(false)
  expect(params.has('client_secret')).toBe(false)
  await expect(signIn.start()).resolves.toEqual({ status: 'busy' })
  expect(openExternal).toHaveBeenCalledTimes(1)
  signIn.cancel()
  await expect(result).resolves.toEqual({ status: 'cancelled' })
  await expect(callback(params, { error: 'access_denied' })).rejects.toThrow()

  const restarted = launch()
  const next = await begin(restarted)
  expect(next.params.get('ext_agent_host_id')).toBe(params.get('ext_agent_host_id'))
  for (const name of ['state', 'nonce', 'code_challenge']) {
    expect(params.get(name)).toBeTruthy()
    expect(next.params.get(name)).toBeTruthy()
    expect(next.params.get(name)).not.toBe(params.get(name))
  }
  restarted.cancel()
  await expect(next.result).resolves.toEqual({ status: 'cancelled' })
})

test('cancelling during installation setup opens only the retried browser request', async () => {
  const { signIn, begin, openExternal } = setupSignIn()
  const first = signIn.start()
  signIn.cancel()
  await expect(first).resolves.toEqual({ status: 'cancelled' })
  const retry = await begin(signIn)
  await callback(retry.params, { error: 'access_denied' })
  await expect(retry.result).resolves.toEqual({ status: 'denied' })
  expect(openExternal).toHaveBeenCalledTimes(1)
})

test('a mismatched state cannot end the attempt and denial permits a fresh retry', async () => {
  const { signIn, begin, fetchImpl } = setupSignIn()
  const first = await begin(signIn)
  expect((await callback(first.params, { state: 'wrong', error: 'access_denied' })).status).toBe(400)
  await callback(first.params, { error: 'access_denied' })
  await expect(first.result).resolves.toEqual({ status: 'denied' })
  expect(await signIn.account()).toBeNull()

  const retry = await begin(signIn)
  expect((await callback(retry.params, { ...approval, state: first.params.get('state') })).status).toBe(400)
  await callback(retry.params, { code: approval.code })
  await expect(retry.result).resolves.toEqual({ status: 'invalid' })
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('the code exchange uses the original PKCE challenge and exposes only the verified account', async () => {
  const { signIn, begin, fetchImpl, launch, storage, openExternal } = setupSignIn()
  const { params, result } = await begin(signIn)
  mockIdentity(fetchImpl, params)
  const page = await callback(params, approval)
  await expect(result).resolves.toEqual({ status: 'signed-in', account })
  expect(await signIn.account()).toEqual(account)
  const restarted = launch()
  expect(await restarted.account()).toStrictEqual(account)
  expect(await restarted.start()).toStrictEqual({ status: 'signed-in', account })
  expect(openExternal).toHaveBeenCalledTimes(1)
  expect(await storage.load()).toMatchObject({
    issuer, subject: 'test-user', clientId: approval.client_id, hostId: params.get('ext_agent_host_id'),
    accessToken: 'private-access', refreshToken: 'private-refresh', idToken: expect.any(String),
    expiresAt: expect.any(Number), scopes: ['openid', 'chatgpt.tokens.use.direct', 'resource.invoke'],
  })
  expect(fetchImpl).toHaveBeenCalledTimes(2)
  const [[endpoint, options], [keyEndpoint]] = fetchImpl.mock.calls
  expect(endpoint).toBe(issuer + '/api/accounts/oauth/token')
  expect(keyEndpoint).toBe(issuer + '/.well-known/jwks.json')
  expect(options.method).toBe('POST')
  const form = new URLSearchParams(options.body)
  expect(Object.fromEntries(form)).toEqual({
    ...approval, grant_type: 'authorization_code', resource: params.get('resource'),
    redirect_uri: params.get('redirect_uri'), code_verifier: expect.any(String),
  })
  expect(createHash('sha256').update(form.get('code_verifier')).digest('base64url'))
    .toBe(params.get('code_challenge'))
  expect(page.status).toBe(200)
  expect(page.headers['content-type']).toContain('text/html')
  expect(page.headers['cache-control']).toContain('no-store')
  expect(page.headers['referrer-policy']).toBe('no-referrer')
  expect(page.body).toContain('history.replaceState')
  expect(page.body).toContain('Signed in to Redstein')
  expect(page.body).toContain('Redstein')
  for (const secret of [approval.code, params.get('state'), account.email, 'private-access', 'private-refresh']) {
    expect(page.body).not.toContain(secret)
  }
})

test.each([
  ['missing', undefined],
  ['identity only', 'openid email profile resource.invoke'],
  ['similar permission', 'openid chatgpt.tokens.use.direct.extra'],
  ['malformed', ['chatgpt.tokens.use.direct']],
])('keeps the verified account without plan access when token scopes are %s', async (_, scope) => {
  const { signIn, begin, fetchImpl } = setupSignIn()
  const { params, result } = await begin(signIn)
  const requested = params.get('scope')
  mockIdentity(fetchImpl, params, { scope: requested }, false, { scope })
  await callback(params, { ...approval, scope: requested })
  const expected = { ...profile, planAccess: false }
  await expect(result).resolves.toEqual({ status: 'signed-in', account: expected })
  expect(await signIn.account()).toEqual(expected)
  expect(fetchImpl).toHaveBeenCalledTimes(2)
})

test.each([
  ['signature', {}, true],
  ['issuer', { iss: 'https://example.org' }],
  ['audience', { aud: 'other-client' }],
  ['nonce', { nonce: 'another-attempt' }],
  ['missing nonce', { nonce: undefined }],
  ['expiration', { exp: 1 }],
  ['missing expiration', { exp: undefined }],
  ['subject', { sub: '' }],
])('rejects an invalid identity token (%s)', async (_, overrides, tamper) => {
  const { signIn, begin, fetchImpl } = setupSignIn()
  const { params, result } = await begin(signIn)
  mockIdentity(fetchImpl, params, overrides, tamper)
  await callback(params, approval)
  await expect(result).resolves.toEqual({ status: 'invalid' })
  expect(await signIn.account()).toBeNull()
})

test('a retry reuses the issued registration and rejects a different client ID', async () => {
  const { signIn, launch, begin, fetchImpl } = setupSignIn()
  const first = await begin(signIn)
  fetchImpl.mockResolvedValueOnce(Response.json({ error: 'invalid_grant' }, { status: 400 }))
  await callback(first.params, approval)
  await expect(first.result).resolves.toEqual({ status: 'invalid' })

  const wrong = await begin(launch())
  expect(wrong.params.get('client_id')).toBe(approval.client_id)
  expect(wrong.params.has('agent_name_hint')).toBe(false)
  await callback(wrong.params, { ...approval, client_id: 'oaiapp_different' })
  await expect(wrong.result).resolves.toEqual({ status: 'invalid' })
  expect(fetchImpl).toHaveBeenCalledTimes(1)

  const retry = await begin(signIn)
  mockIdentity(fetchImpl, retry.params)
  await callback(retry.params, { code: 'fresh-code' })
  await expect(retry.result).resolves.toEqual({ status: 'signed-in', account })
})

test('a failed exchange keeps error details private and the next exchange can be cancelled', async () => {
  const { signIn, begin, fetchImpl } = setupSignIn()
  const first = await begin(signIn)
  fetchImpl.mockRejectedValueOnce(new Error('private-access'))
  const page = await callback(first.params, approval)
  expect(page.body).not.toContain('private-access')
  await expect(first.result).resolves.toEqual({ status: 'error' })

  const retry = await begin(signIn)
  fetchImpl.mockImplementationOnce((_, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason))
  }))
  const pending = callback(retry.params, approval).catch(() => null)
  await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(2))
  signIn.cancel()
  await expect(retry.result).resolves.toEqual({ status: 'cancelled' })
  expect(fetchImpl.mock.calls[1][1].signal.aborted).toBe(true)
  await pending
  expect(await signIn.account()).toBeNull()
})

test('unavailable protection stops sign-in before the browser opens', async () => {
  const { signIn, storage, openExternal } = setupSignIn()
  storage.available.mockResolvedValue(false)
  expect(await signIn.start()).toEqual({ status: 'unavailable' })
  expect(openExternal).not.toHaveBeenCalled()
})

test('a failed save does not report success or expose the storage error', async () => {
  const { signIn, storage, fetchImpl, begin } = setupSignIn()
  storage.save.mockRejectedValueOnce(new Error('private-refresh'))
  const { params, result } = await begin(signIn)
  mockIdentity(fetchImpl, params)
  const page = await callback(params, approval)
  expect(page.body).not.toContain('private-refresh')
  expect(page.body).toContain('could not save')
  expect(await result).toStrictEqual({ status: 'storage-error' })
  expect(await signIn.account()).toBeNull()
})

const expired = Object.freeze({
  ...profile, version: 1, issuer, hostId: 'test-host', clientId: approval.client_id, subject: 'test-user',
  accessToken: 'old-access', refreshToken: 'old-refresh', expiresAt: 1,
  idToken: signedIdentity(new URLSearchParams({ nonce: 'original' }), { exp: 1 }),
  scopes: ['openid', 'chatgpt.tokens.use.direct'],
})
const renewed = { access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 600 }

test('refresh uses the issued client and retains the identity and scopes when omitted', async () => {
  const fetchImpl = vi.fn().mockResolvedValueOnce(Response.json(renewed))
  const { signal } = new AbortController()
  const before = Date.now()
  const session = await refreshSession(expired, fetchImpl, signal)
  expect(session).toEqual({
    ...expired, accessToken: renewed.access_token, refreshToken: renewed.refresh_token, expiresAt: expect.any(Number),
  })
  expect(session.expiresAt).toBeGreaterThanOrEqual(before + 600000)
  expect(session.expiresAt).toBeLessThanOrEqual(Date.now() + 600000)
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  const [endpoint, options] = fetchImpl.mock.calls[0]
  expect(endpoint).toBe(issuer + '/api/accounts/oauth/token')
  expect(options).toMatchObject({
    method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  })
  expect(options.signal).toBe(signal)
  expect(Object.fromEntries(new URLSearchParams(options.body))).toEqual({
    grant_type: 'refresh_token', client_id: expired.clientId, refresh_token: expired.refreshToken,
    resource: 'https://api.openai.com/v1',
  })
})

test('refresh accepts a verified replacement identity without a nonce and honors reduced scopes', async () => {
  vi.stubGlobal('crypto', webcrypto)
  const fetchImpl = vi.fn()
  mockIdentity(fetchImpl, new URLSearchParams(), { nonce: undefined }, false, { scope: 'openid' })
  const session = await refreshSession(expired, fetchImpl, new AbortController().signal)
  expect(session).toMatchObject({
    subject: expired.subject, hostId: expired.hostId, clientId: expired.clientId,
    accessToken: 'private-access', refreshToken: 'private-refresh', scopes: ['openid'],
    idToken: expect.stringMatching(/^.+\..+\..+$/),
  })
})

test.each([
  ['subject', { sub: 'different-user' }, false],
  ['nonce', { nonce: 'different' }, false],
  ['audience', { aud: [approval.client_id, 'extra'], azp: approval.client_id }, false],
  ['signature', {}, true],
])('refresh rejects a replacement identity with an invalid %s', async (_, claims, tamper) => {
  vi.stubGlobal('crypto', webcrypto)
  const fetchImpl = vi.fn()
  mockIdentity(fetchImpl, new URLSearchParams(), { nonce: undefined, ...claims }, tamper)
  await expect(refreshSession(expired, fetchImpl, new AbortController().signal)).resolves.toBeNull()
})

test.each([
  { access_token: undefined }, { access_token: ' ' }, { access_token: expired.accessToken },
  { refresh_token: undefined }, { refresh_token: '' }, { refresh_token: expired.refreshToken },
  { scope: ['openid'] }, { token_type: 'Basic' }, { token_type: 1 }, { id_token: null },
  { expires_in: 0 }, { expires_in: '600' }, { expires_in: Number.MAX_SAFE_INTEGER },
])('refresh rejects invalid token fields %j', async fields => {
  const fetchImpl = vi.fn().mockResolvedValueOnce(Response.json({ ...renewed, ...fields }))
  await expect(refreshSession(expired, fetchImpl, new AbortController().signal)).resolves.toBeNull()
})

test('refresh skips missing credentials and distinguishes rejected grants from server errors', async () => {
  const { signal } = new AbortController()
  const fetchImpl = vi.fn()
  await expect(refreshSession({ ...expired, refreshToken: null }, fetchImpl, signal)).resolves.toBeNull()
  expect(fetchImpl).not.toHaveBeenCalled()
  for (const status of [400, 401]) {
    fetchImpl.mockResolvedValueOnce(Response.json({ error: 'invalid_grant' }, { status }))
    await expect(refreshSession(expired, fetchImpl, signal)).resolves.toBeNull()
  }
  fetchImpl.mockResolvedValueOnce(Response.json({ error: 'invalid_client' }, { status: 400 }))
    .mockResolvedValueOnce(new Response('private-error', { status: 503 }))
    .mockRejectedValueOnce(new Error('private network details'))
  for (let i = 0; i < 3; i++) {
    await expect(refreshSession(expired, fetchImpl, signal)).rejects.toThrow('Token refresh failed')
  }
})

async function setupExpiredSignIn() {
  const fixture = setupSignIn()
  const { signIn, storage, begin, fetchImpl } = fixture
  const first = await begin(signIn)
  mockIdentity(fetchImpl, first.params)
  await callback(first.params, approval)
  expect(await first.result).toEqual({ status: 'signed-in', account })
  fetchImpl.mockClear()
  return { ...fixture, saved: { ...await storage.load(), expiresAt: 1 } }
}

const visibleModel = { slug: 'test-z', display_name: 'Model Z', visibility: 'list' }

test('Codex gets only the refreshed access token and a cancellation signal in the main process', async () => {
  const { launch, storage, saved, fetchImpl } = await setupExpiredSignIn()
  storage.load.mockResolvedValueOnce(saved)
  fetchImpl.mockResolvedValueOnce(Response.json(renewed))
  const signIn = launch()
  const run = vi.fn().mockResolvedValue({ status: 'success', extra: 'private' })
  expect(await signIn.withCodexAccess(run)).toStrictEqual({ status: 'success' })
  expect(run).toHaveBeenCalledExactlyOnceWith({ accessToken: renewed.access_token, signal: expect.any(AbortSignal) })
  run.mockRejectedValueOnce(new Error('private'))
  expect(await signIn.withCodexAccess(run)).toStrictEqual({ status: 'failed' })
  expect(fetchImpl).toHaveBeenCalledTimes(1)
})

test('Codex returns models only on explicit catalog requests for the current session', async () => {
  const { signIn } = await setupExpiredSignIn()
  const models = [{ id: 'id', model: 'sample', displayName: 'Sample' }]
  const run = async () => ({ status: 'success', models, extra: 'private' })
  expect(await signIn.withCodexAccess(run)).toStrictEqual({ status: 'success' })
  expect(await signIn.withCodexAccess(run, { includeModels: true })).toStrictEqual({ status: 'success', models })
  const stale = await signIn.withCodexAccess(async () => {
    await signIn.disconnect()
    return run()
  }, { includeModels: true, refresh: true })
  expect(stale).toStrictEqual({ status: 'unauthorized' })
})

test('Codex never starts without an authorized plan, including after a scope downgrade', async () => {
  const { launch, storage, saved, fetchImpl } = await setupExpiredSignIn()
  storage.load.mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ ...saved, refreshToken: null })
    .mockResolvedValueOnce({ ...saved, expiresAt: Date.now() + 60000, scopes: ['openid'] })
    .mockResolvedValueOnce(saved)
  fetchImpl.mockResolvedValueOnce(Response.json({ ...renewed, scope: 'openid' }))
  const run = vi.fn()
  for (let i = 0; i < 4; i++) {
    expect(await launch().withCodexAccess(run)).toStrictEqual({ status: 'unauthorized' })
  }
  expect(run).not.toHaveBeenCalled()
  expect(fetchImpl).toHaveBeenCalledTimes(1)
})

test('disconnect aborts Codex and rejects stale success', async () => {
  const { signIn } = await setupExpiredSignIn()
  let observed
  const result = await signIn.withCodexAccess(async ({ signal }) => {
    observed = signal
    await signIn.disconnect()
    return { status: 'success' }
  })
  expect(observed.aborted).toBe(true)
  expect(result).toStrictEqual({ status: 'unauthorized' })
})

test('Codex aborts at token expiry without waiting for another account lookup', async () => {
  const { signIn } = await setupExpiredSignIn()
  vi.useFakeTimers()
  onTestFinished(() => vi.useRealTimers())
  let observed
  const result = await signIn.withCodexAccess(async ({ signal }) => {
    observed = signal
    vi.advanceTimersByTime(601000)
    return { status: 'success' }
  })
  expect(observed.aborted).toBe(true)
  expect(result).toStrictEqual({ status: 'unauthorized' })
})

test('discovery keeps only supported intelligence levels and a matching default', async () => {
  const { signIn, fetchImpl } = await setupExpiredSignIn()
  fetchImpl.mockResolvedValueOnce(Response.json({ models: [
    {
      ...visibleModel,
      supported_reasoning_levels: [
        { effort: 'medium', description: 'private' }, null, { effort: 'unknown' },
        { effort: 'high' }, { effort: 'medium' },
      ],
      default_reasoning_level: 'high',
    },
    {
      ...visibleModel, slug: 'single',
      supported_reasoning_levels: [{ effort: 'low' }], default_reasoning_level: 'high',
    },
    { ...visibleModel, slug: 'plain', supported_reasoning_levels: {}, default_reasoning_level: 'high' },
  ] }))
  expect(await signIn.listModels()).toStrictEqual({ models: [
    { slug: 'test-z', displayName: 'Model Z', reasoningEfforts: ['medium', 'high'], defaultReasoningEffort: 'high' },
    { slug: 'single', displayName: 'Model Z', reasoningEfforts: ['low'] },
    { slug: 'plain', displayName: 'Model Z' },
  ] })
})

test('model discovery uses the renewed ChatGPT token and shares the ordered display catalog', async () => {
  const { launch, storage, saved, fetchImpl } = await setupExpiredSignIn()
  storage.load.mockResolvedValueOnce(saved)
  const signIn = launch()
  fetchImpl.mockResolvedValueOnce(Response.json(renewed))
    .mockResolvedValueOnce(Response.json({ models: [
      { ...visibleModel, extra: 'private' },
      { visibility: 'hide' },
      { slug: 'test-a', display_name: 'Model A', visibility: 'list' },
    ] }))
  const expected = { models: [{ slug: 'test-z', displayName: 'Model Z' }, { slug: 'test-a', displayName: 'Model A' }] }
  expect(await Promise.all([signIn.listModels(), signIn.listModels()])).toStrictEqual([expected, expected])
  expect(await signIn.listModels()).toStrictEqual(expected)
  expect(fetchImpl).toHaveBeenCalledTimes(2)
  expect(fetchImpl).toHaveBeenLastCalledWith('https://api.openai.com/v1/models', expect.objectContaining({
    headers: { Authorization: 'Bearer ' + renewed.access_token }, redirect: 'error',
  }))
  fetchImpl.mockResolvedValueOnce(Response.json({ models: [] }))
  expect(await signIn.listModels(true)).toStrictEqual({ models: [] })
  expect(await signIn.listModels()).toStrictEqual({ models: [] })
  expect(fetchImpl).toHaveBeenCalledTimes(3)
})

test('discovery requires a signed-in account with current plan access', async () => {
  const { launch, storage, saved, fetchImpl } = await setupExpiredSignIn()
  storage.load.mockResolvedValueOnce(null).mockResolvedValueOnce(saved)
  expect(await launch().listModels()).toEqual({ error: 'ChatGPT plan access is unavailable.' })
  expect(fetchImpl).not.toHaveBeenCalled()
  fetchImpl.mockResolvedValueOnce(Response.json({ ...renewed, scope: 'openid' }))
  expect(await launch().listModels()).toEqual({ error: 'ChatGPT plan access is unavailable.' })
  expect(fetchImpl).toHaveBeenCalledTimes(1)
})

test('a cached catalog is no longer usable when renewal drops plan access', async () => {
  const { signIn, fetchImpl, storage } = await setupExpiredSignIn()
  fetchImpl.mockResolvedValueOnce(Response.json({ models: [visibleModel] }))
    .mockResolvedValueOnce(Response.json({ ...renewed, scope: 'openid' }))
  expect((await signIn.listModels()).models).toHaveLength(1)
  const { expiresAt } = await storage.load()
  const clock = vi.spyOn(Date, 'now').mockReturnValue(expiresAt + 1)
  onTestFinished(() => clock.mockRestore())
  expect(await signIn.listModels()).toEqual({ error: 'ChatGPT plan access is unavailable.' })
  expect(await signIn.listModels()).toEqual({ error: 'ChatGPT plan access is unavailable.' })
  expect(fetchImpl).toHaveBeenCalledTimes(2)
})

test('model failures hide response details and allow a fresh request', async () => {
  const { signIn, fetchImpl } = await setupExpiredSignIn()
  fetchImpl.mockRejectedValueOnce(new Error('private network details'))
    .mockResolvedValueOnce(new Response('private error', { status: 403 }))
    .mockResolvedValueOnce(Response.json({ data: [] }))
    .mockResolvedValueOnce(Response.json({ models: [{ ...visibleModel, slug: ' ' }] }))
    .mockResolvedValueOnce(Response.json({ models: [] }))
  for (let i = 0; i < 4; i++) {
    expect(await signIn.listModels()).toStrictEqual({ error: 'Could not load ChatGPT models. Try again.' })
  }
  expect(await signIn.listModels()).toStrictEqual({ models: [] })
})

test('disconnect aborts model discovery and a late catalog cannot replace a new account’s models', async () => {
  const { signIn, begin, fetchImpl } = await setupExpiredSignIn()
  let complete
  fetchImpl.mockImplementationOnce(() => new Promise(resolve => { complete = resolve }))
  const pending = signIn.listModels()
  await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1))
  await signIn.disconnect()
  expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(true)
  const next = await begin(signIn)
  mockIdentity(fetchImpl, next.params, { sub: 'other-user' }, false, { access_token: 'other-access' })
  await callback(next.params, approval)
  expect(await next.result).toEqual({ status: 'signed-in', account })
  fetchImpl.mockResolvedValueOnce(Response.json({ models: [] }))
  expect(await signIn.listModels()).toStrictEqual({ models: [] })
  complete(Response.json({ models: [visibleModel] }))
  expect(await pending).toEqual({ error: expect.any(String) })
  expect(await signIn.listModels()).toStrictEqual({ models: [] })
})

test('concurrent account checks share one refresh and expose only the updated account', async () => {
  const { launch, storage, saved, fetchImpl, openExternal } = await setupExpiredSignIn()
  storage.load.mockResolvedValueOnce(saved)
  fetchImpl.mockResolvedValueOnce(Response.json({ ...renewed, scope: 'openid' }))
  const restarted = launch()
  const updated = { ...profile, planAccess: false }
  expect(await Promise.all([restarted.account(), restarted.account()])).toStrictEqual([updated, updated])
  expect(await restarted.account()).toStrictEqual(updated)
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  expect(fetchImpl.mock.calls[0][1].body.get('refresh_token')).toBe(saved.refreshToken)
  expect(storage.save).toHaveBeenCalledTimes(2)
  expect(await storage.load()).toMatchObject({ refreshToken: renewed.refresh_token })
  expect(openExternal).toHaveBeenCalledTimes(1)
})

test('sign-in waits for an ongoing refresh before deciding whether to open the browser', async () => {
  const { launch, storage, saved, fetchImpl, openExternal } = await setupExpiredSignIn()
  storage.load.mockResolvedValueOnce(saved)
  const response = Promise.withResolvers()
  fetchImpl.mockReturnValueOnce(response.promise)
  const restarted = launch()
  const checking = restarted.account()
  await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1))
  const starting = restarted.start()
  response.resolve(Response.json(renewed))
  expect(await checking).toStrictEqual(account)
  expect(await starting).toStrictEqual({ status: 'signed-in', account })
  expect(openExternal).toHaveBeenCalledTimes(1)
})

test('a temporary refresh failure allows a later account check to recover', async () => {
  const { launch, storage, saved, fetchImpl } = await setupExpiredSignIn()
  storage.load.mockResolvedValueOnce(saved)
  fetchImpl.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(Response.json(renewed))
  const restarted = launch()
  expect(await restarted.account()).toEqual({ status: 'expired' })
  expect(storage.save).toHaveBeenCalledTimes(1)
  expect(await restarted.account()).toStrictEqual(account)
  expect(fetchImpl).toHaveBeenCalledTimes(2)
})

test('a failed encrypted save never exposes the renewed account or retries the consumed token', async () => {
  const { launch, storage, saved, fetchImpl } = await setupExpiredSignIn()
  storage.load.mockResolvedValueOnce(saved)
  storage.save.mockRejectedValueOnce(new Error('private storage details'))
  fetchImpl.mockResolvedValueOnce(Response.json(renewed))
  const restarted = launch()
  expect(await restarted.account()).toStrictEqual({ status: 'storage-error' })
  expect(await restarted.account()).toStrictEqual({ status: 'storage-error' })
  expect(fetchImpl).toHaveBeenCalledTimes(1)
})

test('a rejected refresh requires reauthorization with the same identity', async () => {
  const { launch, storage, saved, begin, fetchImpl } = await setupExpiredSignIn()
  storage.load.mockResolvedValueOnce({ ...saved, hostId: 'different-host' })
  expect(await launch().account()).toEqual({ status: 'storage-error' })
  storage.load.mockResolvedValueOnce(saved)
  fetchImpl.mockResolvedValueOnce(Response.json({ error: 'invalid_grant' }, { status: 400 }))
  const restarted = launch()
  expect(await restarted.account()).toEqual({ status: 'expired' })
  expect(await restarted.account()).toEqual({ status: 'expired' })
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  const retry = await begin(restarted)
  expect(retry.params.get('client_id')).toBe(approval.client_id)
  mockIdentity(fetchImpl, retry.params, { sub: 'different-user' })
  await callback(retry.params, approval)
  expect(await retry.result).toEqual({ status: 'invalid' })
  expect(storage.save).toHaveBeenCalledTimes(1)
  expect(await restarted.account()).toEqual({ status: 'expired' })
  const original = await begin(restarted)
  mockIdentity(fetchImpl, original.params)
  await callback(original.params, approval)
  expect(await original.result).toEqual({ status: 'signed-in', account })
  expect(await restarted.account()).toStrictEqual(account)
})

test('sign-in never reuses a different installation’s registration', async () => {
  const { signIn, storage, begin } = setupSignIn()
  storage.registration.load.mockResolvedValueOnce({ hostId: 'other-host', clientId: approval.client_id })
  const attempt = await begin(signIn)
  expect(attempt.params.get('client_id')).toBe('dynamic_agent_client')
  signIn.cancel()
  expect(await attempt.result).toEqual({ status: 'cancelled' })
})

test('unreadable registration stops sign-in before requesting a duplicate', async () => {
  const { signIn, storage, openExternal } = setupSignIn()
  storage.registration.load.mockRejectedValueOnce(new Error('unreadable'))
  expect(await signIn.start()).toEqual({ status: 'storage-error' })
  expect(openExternal).not.toHaveBeenCalled()
})

test('disconnect permits a different account on the same installation', async () => {
  const { signIn, launch, saved, storage, begin, fetchImpl } = await setupExpiredSignIn()
  expect(await signIn.disconnect()).toStrictEqual({ status: 'disconnected' })
  expect(await signIn.account()).toBeNull()
  expect(fetchImpl).not.toHaveBeenCalled()
  expect(await storage.load()).toBeNull()
  const next = await begin(launch())
  expect(next.params.get('client_id')).toBe(saved.clientId)
  expect(next.params.has('agent_name_hint')).toBe(false)
  expect(next.params.get('ext_agent_host_id')).toBe(saved.hostId)
  const client = saved.clientId
  mockIdentity(fetchImpl, next.params, { aud: client, sub: 'other-user', name: 'Sam' })
  await callback(next.params, { ...approval, client_id: client })
  expect(await next.result).toEqual({ status: 'signed-in', account: { ...account, name: 'Sam' } })
  expect(await storage.load()).toMatchObject({ clientId: client, subject: 'other-user' })
})

test('disconnect cancels a pending browser attempt and closes its callback', async () => {
  const { signIn, begin, storage } = setupSignIn()
  const { params, result } = await begin(signIn)
  expect(await signIn.disconnect()).toStrictEqual({ status: 'disconnected' })
  expect(await result).toEqual({ status: 'cancelled' })
  await expect(callback(params, approval)).rejects.toThrow()
  expect(storage.save).not.toHaveBeenCalled()
})

test('disconnect waits for refresh and prevents a competing sign-in from restoring the account', async () => {
  const { launch, storage, saved, fetchImpl } = await setupExpiredSignIn()
  storage.load.mockResolvedValueOnce(saved)
  const response = Promise.withResolvers()
  fetchImpl.mockReturnValueOnce(response.promise)
  const restarted = launch()
  const checking = restarted.account()
  await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1))
  const disconnecting = restarted.disconnect()
  expect(await restarted.start()).toEqual({ status: 'busy' })
  expect(storage.remove).not.toHaveBeenCalled()
  response.resolve(Response.json(renewed))
  await checking
  expect(await disconnecting).toStrictEqual({ status: 'disconnected' })
  expect(await restarted.account()).toBeNull()
  expect(await launch().account()).toBeNull()
})

test('failed removal keeps the account available for retry without exposing storage details', async () => {
  const { signIn, storage } = await setupExpiredSignIn()
  storage.remove.mockRejectedValueOnce(new Error('private storage details'))
  expect(await signIn.disconnect()).toStrictEqual({ status: 'storage-error' })
  expect(await signIn.account()).toStrictEqual(account)
  expect(await signIn.disconnect()).toStrictEqual({ status: 'disconnected' })
  expect(await signIn.account()).toBeNull()
})

test('a failed browser launch and a timeout both release the pending attempt', async () => {
  const { signIn, openExternal } = setupSignIn(150)
  openExternal.mockRejectedValueOnce(new Error('Cannot open browser'))
  await expect(signIn.start()).resolves.toEqual({ status: 'error' })
  await expect(signIn.start()).resolves.toEqual({ status: 'timeout' })
  await expect(signIn.start()).resolves.toEqual({ status: 'timeout' })
  expect(openExternal).toHaveBeenCalledTimes(3)
})
