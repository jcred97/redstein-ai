import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
import { createChatGPTSignIn } from '../electron/auth/chatgpt-sign-in.cjs'
import { createChatGPTStorage } from '../electron/auth/chatgpt-storage.cjs'

const record = { email: 'test@example.com', refreshToken: 'synthetic-token' }

function setup() {
  const directory = mkdtempSync(join(tmpdir(), 'redstein-storage-'))
  onTestFinished(() => rmSync(directory, { recursive: true, force: true }))
  const vault = new Map()
  const safeStorage = {
    isAsyncEncryptionAvailable: vi.fn(() => true),
    encryptStringAsync: vi.fn(value => {
      const id = 'encrypted-' + vault.size
      vault.set(id, value)
      return Buffer.from(id)
    }),
    decryptStringAsync: vi.fn(async buffer => ({ result: vault.get(buffer.toString()) })),
  }
  const open = () => createChatGPTStorage({ directory, safeStorage })
  const file = join(directory, 'chatgpt-session.enc')
  return { directory, file, safeStorage, open, storage: open() }
}

test('only encrypted bytes persist across restart and replacement', async () => {
  const { directory, file, storage, open } = setup()
  expect(await storage.load()).toBeNull()
  await storage.save(record)
  expect(readFileSync(file, 'utf8')).toBe('encrypted-0')
  expect(await open().load()).toEqual(record)
  const updated = { ...record, refreshToken: 'rotated-token' }
  await storage.save(updated)
  expect(await open().load()).toEqual(updated)
  expect(readdirSync(directory)).toEqual(['chatgpt-session.enc'])
})

async function setupExpiredProfile() {
  const fixture = setup()
  const { directory, storage, open } = fixture
  const expired = {
    ...record, version: 1, issuer: 'https://auth.openai.com', hostId: 'test-host',
    clientId: 'oaiapp_test123', subject: 'test-user', name: 'Alex', scopes: ['openid'],
    idToken: 'synthetic-id', accessToken: 'old-access', expiresAt: 1,
  }
  writeFileSync(join(directory, 'chatgpt-host-id'), expired.hostId)
  await storage.save(expired)
  const fetchImpl = vi.fn().mockResolvedValueOnce(Response.json({
    access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600,
    scope: 'openid chatgpt.tokens.use.direct',
  }))
  const openExternal = vi.fn()
  const launch = () => createChatGPTSignIn({ directory, storage: open(), fetchImpl, openExternal })
  return { ...fixture, expired, launch, fetchImpl, openExternal }
}

test('a refreshed session restores from the encrypted file without another refresh or sign-in', async () => {
  const { launch, directory, file, expired, open, fetchImpl, openExternal } = await setupExpiredProfile()
  const account = { name: expired.name, email: expired.email, planAccess: true }
  expect(await launch().account()).toStrictEqual(account)
  expect(readFileSync(file, 'utf8')).toBe('encrypted-1')
  expect(readdirSync(directory).sort()).toEqual(['chatgpt-host-id', 'chatgpt-session.enc'])
  const saved = await open().load()
  expect(saved).toStrictEqual({
    ...expired, accessToken: 'new-access', refreshToken: 'new-refresh',
    scopes: ['openid', 'chatgpt.tokens.use.direct'], expiresAt: expect.any(Number),
  })
  expect(saved.expiresAt).toBeGreaterThan(Date.now())
  expect(await launch().account()).toStrictEqual(account)
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  expect(openExternal).not.toHaveBeenCalled()
})

const planModels = { models: ['first', 'second'].map(slug => ({ slug, display_name: slug, visibility: 'list' })) }

async function setupTextRequest() {
  const fixture = await setupExpiredProfile()
  const signIn = fixture.launch()
  const { accountKey } = await signIn.modelPreference()
  fixture.fetchImpl.mockResolvedValueOnce(Response.json(planModels))
  await signIn.listModels()
  await signIn.modelPreference({ accountKey, model: 'second' })
  fixture.fetchImpl.mockClear()
  return { ...fixture, signIn, request: { accountKey, model: 'first', prompt: 'Say hello' } }
}

const hello = 'data: {"type":"response.output_text.delta","delta":"Hello"}\n\n'
const completed = 'data: {"type":"response.completed","response":{"status":"completed"}}\n\n'

test.each([undefined, 'synthetic-api-key'])('plan text uses only the refreshed account and draft model with API key %s', async key => {
  vi.stubEnv('OPENAI_API_KEY', key)
  onTestFinished(() => vi.unstubAllEnvs())
  const { launch, storage, expired, request, fetchImpl, directory } = await setupTextRequest()
  await storage.save(expired)
  const signIn = launch()
  fetchImpl.mockResolvedValueOnce(Response.json({
    access_token: 'fresh-plan-token', refresh_token: 'rotated', expires_in: 3600,
    scope: 'openid chatgpt.tokens.use.direct',
  })).mockResolvedValueOnce(Response.json({ models: [
    { ...planModels.models[0], supported_reasoning_levels: [{ effort: 'low' }] },
  ] })).mockResolvedValueOnce(new Response(hello + completed, { headers: { 'Content-Type': 'text/event-stream' } }))
  expect(await signIn.requestText({ ...request, effort: 'low' })).toStrictEqual({ text: 'Hello' })
  expect(fetchImpl).toHaveBeenCalledTimes(3)
  const [url, options] = fetchImpl.mock.calls[2]
  expect(url).toBe('https://api.openai.com/v1/responses')
  expect(new Headers(options.headers).get('authorization')).toBe('Bearer fresh-plan-token')
  expect(JSON.parse(options.body)).toStrictEqual({
    instructions: expect.stringContaining('You are Redstein'),
    model: 'first', input: [{ role: 'user', content: request.prompt }], reasoning: { effort: 'low' },
    stream: true, store: false,
  })
  expect(await signIn.modelPreference()).toStrictEqual({ accountKey: request.accountKey, model: 'second' })
  expect(readdirSync(directory).sort()).toEqual(['chatgpt-host-id', 'chatgpt-model-preferences.enc', 'chatgpt-session.enc'])
})

test.each([
  ['default', 120, { outputTokens: 120, reportedSpeed: 'standard' }],
  ['standard', 0, { outputTokens: 0, reportedSpeed: 'standard' }],
  ['priority', undefined, { reportedSpeed: 'fast' }],
  ['fast', -1, { reportedSpeed: 'fast' }],
  ['ultrafast', 1.5, { reportedSpeed: 'ultrafast' }],
  ['unknown', 42, { outputTokens: 42 }],
  [undefined, '42', {}],
  [null, Number.MAX_SAFE_INTEGER + 1, {}],
])('ChatGPT returns only validated completion statistics for tier %j and output %j', async (tier, count, expected) => {
  const { signIn, request, fetchImpl } = await setupTextRequest()
  const response = {
    service_tier: tier, id: 'private',
    usage: { output_tokens: count, total_tokens: 500, output_tokens_details: { reasoning_tokens: 10 } },
  }
  const event = JSON.stringify({ type: 'response.completed', response })
  fetchImpl.mockResolvedValueOnce(new Response(hello + 'data: ' + event + '\n\n'))
  expect(await signIn.requestText(request)).toStrictEqual({ text: 'Hello', ...expected })
})

test('ChatGPT accepts only catalog speeds and sends the selected tier independently of effort', async () => {
  const { signIn, request, fetchImpl } = await setupTextRequest()
  fetchImpl.mockResolvedValueOnce(Response.json({ models: [{
    ...planModels.models[0], service_tiers: [{ id: 'fast' }, { id: 'private' }],
    supported_reasoning_levels: [{ effort: 'high' }],
  }] }))
  expect((await signIn.listModels(true)).models[0].speeds).toEqual(['fast'])
  expect(await signIn.requestText({ ...request, speed: 'ultrafast' })).toEqual({ error: 'speed-unavailable' })
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  for (const speed of ['fast', undefined]) {
    fetchImpl.mockResolvedValueOnce(new Response(hello + completed, { headers: { 'Content-Type': 'text/event-stream' } }))
    expect(await signIn.requestText({ ...request, speed, effort: 'high' })).toEqual({ text: 'Hello' })
    expect(JSON.parse(fetchImpl.mock.lastCall[1].body)).toMatchObject({
      service_tier: speed ?? 'default', reasoning: { effort: 'high' },
    })
  }
})

test.each([{ id: 'priority' }, 'priority'])('ChatGPT shows Fast and sends %j using the current model catalog', async tier => {
  const { signIn, request, fetchImpl } = await setupTextRequest()
  async function refresh(tiers) {
    fetchImpl.mockResolvedValueOnce(Response.json({ models: [{
      ...planModels.models[0], service_tiers: tiers, additional_speed_tiers: ['fast'],
    }] }))
    return (await signIn.listModels(true)).models[0].speeds
  }
  async function checkFast(expected) {
    fetchImpl.mockResolvedValueOnce(new Response(hello + completed, { headers: { 'Content-Type': 'text/event-stream' } }))
    expect(await signIn.requestText({ ...request, speed: 'fast' })).toEqual({ text: 'Hello' })
    expect(JSON.parse(fetchImpl.mock.lastCall[1].body).service_tier).toBe(expected)
  }

  expect(await refresh([tier])).toEqual(['fast'])
  expect(await signIn.requestText({ ...request, speed: 'priority' })).toEqual({ error: 'speed-unavailable' })
  expect(fetchImpl).toHaveBeenCalledOnce()
  await checkFast('priority')
  expect(await refresh(['fast'])).toEqual(['fast'])
  await checkFast('fast')
  expect(await refresh([])).toBeUndefined()
  fetchImpl.mockClear()
  expect(await signIn.requestText({ ...request, speed: 'fast' })).toEqual({ error: 'speed-unavailable' })
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('ChatGPT offers only Normal for empty current tiers with legacy speeds', async () => {
  const { signIn, request, fetchImpl } = await setupTextRequest()
  fetchImpl.mockResolvedValueOnce(Response.json({ models: [{
    ...planModels.models[0], service_tiers: [], additional_speed_tiers: ['fast', 'ultrafast'],
  }] }))
  expect((await signIn.listModels(true)).models[0].speeds).toBeUndefined()
  fetchImpl.mockClear()
  for (const speed of ['fast', 'ultrafast']) {
    expect(await signIn.requestText({ ...request, speed })).toEqual({ error: 'speed-unavailable' })
  }
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('ChatGPT sends Ultrafast from legacy tiers when current tiers are absent', async () => {
  const { signIn, request, fetchImpl } = await setupTextRequest()
  fetchImpl.mockResolvedValueOnce(Response.json({ models: [{
    ...planModels.models[0], additional_speed_tiers: ['fast', 'ultrafast'],
    supported_reasoning_levels: [{ effort: 'high' }],
  }] }))
  expect((await signIn.listModels(true)).models[0].speeds).toEqual(['fast', 'ultrafast'])
  fetchImpl.mockResolvedValueOnce(new Response(hello + completed, { headers: { 'Content-Type': 'text/event-stream' } }))
  expect(await signIn.requestText({ ...request, speed: 'ultrafast', effort: 'high' })).toEqual({ text: 'Hello' })
  expect(JSON.parse(fetchImpl.mock.lastCall[1].body)).toMatchObject({
    model: request.model, service_tier: 'ultrafast', reasoning: { effort: 'high' },
  })
})

test('ChatGPT reports rejection of an advertised speed without retrying at Normal', async () => {
  const { signIn, request, fetchImpl } = await setupTextRequest()
  fetchImpl.mockResolvedValueOnce(Response.json({ models: [{
    ...planModels.models[0], service_tiers: [{ id: 'fast' }],
  }] }))
  expect((await signIn.listModels(true)).models[0].speeds).toEqual(['fast'])
  fetchImpl.mockClear()
  fetchImpl.mockResolvedValueOnce(Response.json({ error: { param: 'service_tier' } }, { status: 400 }))
  expect(await signIn.requestText({ ...request, speed: 'fast' })).toEqual({ error: 'speed-unavailable' })
  expect(fetchImpl).toHaveBeenCalledOnce()
  expect(JSON.parse(fetchImpl.mock.calls[0][1].body).service_tier).toBe('fast')
})

test('invalid text requests, lost plan access and disconnect never send a prompt', async () => {
  const { signIn, request, launch, storage, fetchImpl } = await setupTextRequest()
  for (const [change, error] of [
    [{ accountKey: 'other' }, 'unauthorized'],
    [{ model: 'missing' }, 'model-unavailable'],
    [{ effort: 'high' }, 'effort-unavailable'],
    [{ prompt: '  ' }, 'invalid-request'],
    [{ prompt: [] }, 'invalid-request'],
  ]) {
    expect(await signIn.requestText({ ...request, ...change })).toStrictEqual({ error })
  }
  await storage.save({ ...await storage.load(), scopes: ['openid'] })
  expect(await launch().requestText(request)).toStrictEqual({ error: 'unauthorized' })
  await signIn.disconnect()
  expect(await signIn.requestText(request)).toStrictEqual({ error: 'unauthorized' })
  expect(fetchImpl).not.toHaveBeenCalled()
})

test('a failed catalog load blocks inference without declaring a model missing', async () => {
  const { launch, request, fetchImpl } = await setupTextRequest()
  fetchImpl.mockResolvedValueOnce(new Response('private', { status: 503 }))
  expect(await launch().requestText(request)).toStrictEqual({ error: 'catalog-unavailable' })
  expect(fetchImpl.mock.calls.map(([url]) => url)).toEqual(['https://api.openai.com/v1/models'])
})

test('a missing model clears its stale catalog without retrying or changing preferences', async () => {
  const { signIn, request, fetchImpl } = await setupTextRequest()
  fetchImpl.mockResolvedValueOnce(Response.json({ error: { code: 'model_not_found' } }, { status: 404 }))
  expect(await signIn.requestText(request)).toStrictEqual({ error: 'model-unavailable' })
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  fetchImpl.mockResolvedValueOnce(Response.json({ models: [planModels.models[1]] }))
  expect(await signIn.listModels()).toEqual({ models: [{ slug: 'second', displayName: 'second' }] })
  expect(await signIn.requestText(request)).toStrictEqual({ error: 'model-unavailable' })
  expect(await signIn.modelPreference()).toMatchObject({ model: 'second' })
  expect(fetchImpl).toHaveBeenCalledTimes(2)
})

test('a rejected plan request never retries or falls back to a configured API key', async () => {
  vi.stubEnv('OPENAI_API_KEY', 'synthetic-api-key')
  onTestFinished(() => vi.unstubAllEnvs())
  const { signIn, request, fetchImpl } = await setupTextRequest()
  fetchImpl.mockResolvedValueOnce(new Response('private details', { status: 401 }))
  const result = await signIn.requestText(request)
  expect(result).toStrictEqual({ error: expect.any(String) })
  expect(result.error).not.toContain('private details')
  expect(fetchImpl).toHaveBeenCalledTimes(1)
})

test('disconnect aborts an active text stream and discards late completion', async () => {
  const { signIn, request, fetchImpl } = await setupTextRequest()
  let stream
  const body = new ReadableStream({
    start(controller) {
      stream = controller
      stream.enqueue(new TextEncoder().encode(hello))
    },
  })
  fetchImpl.mockResolvedValueOnce(new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }))
  const pending = signIn.requestText(request)
  await vi.waitFor(() => expect(fetchImpl).toHaveBeenCalledTimes(1))
  await signIn.disconnect()
  expect(fetchImpl.mock.calls[0][1].signal.aborted).toBe(true)
  if (stream.desiredSize > 0) {
    stream.enqueue(new TextEncoder().encode(completed))
    stream.close()
  }
  expect(await pending).toStrictEqual({ error: expect.any(String) })
})

const codeModel = { id: 'codex-id', model: 'code', displayName: 'Code' }

test('Codex caches only display rows for this session and a failed refresh drops them', async () => {
  const { launch } = await setupExpiredProfile()
  const signIn = launch()
  const preference = () => signIn.modelPreference(undefined, 'codex')
  const original = await preference()
  const list = vi.fn().mockResolvedValue({ status: 'success', models: [{ ...codeModel, private: 'hidden' }] })
  const load = refresh => signIn.withCodexAccess(list, { includeModels: true, refresh })
  const catalog = { status: 'success', models: [codeModel] }
  expect(await load()).toStrictEqual(catalog)
  expect(await preference()).toStrictEqual({ ...original, models: [codeModel] })
  expect(await load()).toStrictEqual(catalog)
  expect(list).toHaveBeenCalledOnce()
  expect(await launch().modelPreference(undefined, 'codex')).toStrictEqual(original)
  const choice = { accountKey: original.accountKey, model: codeModel.model }
  await signIn.modelPreference(choice, 'codex')
  list.mockResolvedValueOnce({ status: 'timeout' })
  expect(await load(true)).toStrictEqual({ status: 'timeout' })
  expect(await preference()).toStrictEqual(choice)
  await expect(signIn.modelPreference(choice, 'codex')).rejects.toThrow()
  expect(await load()).toStrictEqual(catalog)
  expect(list).toHaveBeenCalledTimes(3)
  list.mockResolvedValueOnce({ status: 'success', models: [{ model: 'code' }] })
  expect(await load(true)).toStrictEqual({ status: 'invalid' })
  expect(await preference()).toStrictEqual(choice)
})

test('Codex turns share a missing catalog and a busy refresh keeps the last verified selection', async () => {
  const { launch } = await setupExpiredProfile()
  const signIn = launch()
  const { accountKey } = await signIn.modelPreference(undefined, 'codex')
  const turn = { accountKey, model: codeModel.model }
  const lookup = Promise.withResolvers()
  const loadModels = vi.fn(() => lookup.promise)
  const run = vi.fn().mockResolvedValue({ status: 'success', text: 'Answer', threadId: 'thread' })
  const send = () => signIn.withCodexAccess(run, { turn, loadModels })
  const first = send()
  const second = send()
  await vi.waitFor(() => expect(loadModels).toHaveBeenCalledOnce())
  const refresh = signIn.withCodexAccess(loadModels, { includeModels: true, refresh: true })
  await signIn.modelPreference(undefined, 'codex')
  expect(run).not.toHaveBeenCalled()
  const catalog = { status: 'success', models: [codeModel] }
  lookup.resolve(catalog)
  expect(await refresh).toEqual(catalog)
  expect(await Promise.all([first, second])).toMatchObject([{ status: 'success' }, { status: 'success' }])
  expect(loadModels).toHaveBeenCalledOnce()
  const busy = async () => ({ status: 'busy' })
  expect(await signIn.withCodexAccess(busy, { includeModels: true, refresh: true })).toEqual({ status: 'busy' })
  expect(await signIn.withCodexAccess(run, { turn })).toMatchObject({ status: 'success' })
})

test('Codex intelligence preferences stay separate and unsupported levels cannot run or be saved', async () => {
  const { launch } = await setupExpiredProfile()
  const signIn = launch()
  const { accountKey } = await signIn.modelPreference(undefined, 'codex')
  const models = [{ ...codeModel, reasoningEfforts: ['high'], speeds: ['fast'] }]
  await signIn.withCodexAccess(async () => ({ status: 'success', models }), { includeModels: true })
  const turn = { accountKey, model: codeModel.model, effort: 'low' }
  await expect(signIn.modelPreference(turn, 'codex')).rejects.toThrow()
  const run = vi.fn()
  expect(await signIn.withCodexAccess(run, { turn })).toEqual({ status: 'invalid' })
  expect(await signIn.withCodexAccess(run, { turn: { ...turn, effort: 'high', speed: 'ultrafast' } })).toEqual({ status: 'invalid' })
  expect(run).not.toHaveBeenCalled()
  await signIn.modelPreference({ ...turn, effort: 'high' }, 'codex')
  const reopened = launch()
  expect(await reopened.modelPreference(undefined, 'codex')).toEqual({
    accountKey, model: codeModel.model, efforts: { [codeModel.model]: 'high' },
  })
  expect(await reopened.modelPreference()).not.toHaveProperty('efforts')
})

test('renewing a ChatGPT session drops the Codex catalog while preserving the preference', async () => {
  const { launch, storage, fetchImpl } = await setupExpiredProfile()
  const signIn = launch()
  const expired = vi.fn()
  signIn.onCodexCatalogExpired(expired)
  const read = () => signIn.modelPreference(undefined, 'codex')
  const { accountKey } = await read()
  await signIn.withCodexAccess(async () => ({ status: 'success', models: [codeModel] }), { includeModels: true })
  const choice = { accountKey, model: codeModel.model }
  await signIn.modelPreference(choice, 'codex')
  const { expiresAt } = await storage.load()
  const now = vi.spyOn(Date, 'now').mockReturnValue(expiresAt + 1)
  onTestFinished(() => now.mockRestore())
  fetchImpl.mockResolvedValueOnce(Response.json({
    access_token: 'renewed-access', refresh_token: 'renewed-refresh', expires_in: 3600,
    scope: 'openid chatgpt.tokens.use.direct',
  }))
  expect(await read()).toStrictEqual(choice)
  expect(expired).toHaveBeenCalledOnce()
  await expect(signIn.modelPreference(choice, 'codex')).rejects.toThrow()
})

test('Codex turns require a current catalog and matching account and discard replies after disconnect', async () => {
  const { launch } = await setupExpiredProfile()
  const signIn = launch()
  const { accountKey } = await signIn.modelPreference(undefined, 'codex')
  const turn = { accountKey, model: 'code' }
  const run = vi.fn().mockResolvedValue({ status: 'success', text: 'Answer', threadId: 'thread', outputTokens: 17, private: true })
  expect(await signIn.withCodexAccess(run, { turn })).toEqual({ status: 'invalid' })
  await signIn.withCodexAccess(async () => ({ status: 'success', models: [codeModel] }), { includeModels: true })
  expect(await signIn.withCodexAccess(run, { turn: { ...turn, accountKey: 'other' } })).toEqual({ status: 'unauthorized' })
  expect(await signIn.withCodexAccess(run, { turn: { ...turn, model: 'other' } })).toEqual({ status: 'invalid' })
  expect(run).not.toHaveBeenCalled()
  const answer = { status: 'success', text: 'Answer', threadId: 'thread', outputTokens: 17 }
  expect(await signIn.withCodexAccess(run, { turn })).toStrictEqual(answer)
  const reopened = launch()
  const loadModels = vi.fn(async () => ({ status: 'success', models: [codeModel] }))
  expect(await reopened.withCodexAccess(run, { turn, loadModels })).toStrictEqual(answer)
  expect(await reopened.withCodexAccess(run, { turn, loadModels })).toStrictEqual(answer)
  expect(loadModels).toHaveBeenCalledOnce()
  const late = await signIn.withCodexAccess(async ({ signal }) => {
    await signIn.disconnect()
    expect(signal.aborted).toBe(true)
    return { status: 'success', text: 'Late' }
  }, { turn })
  expect(late).toEqual({ status: 'unauthorized' })
})

test('Codex shares the encrypted account key but keeps separate selections from Chat and its efforts', async () => {
  const { launch, storage, fetchImpl, directory } = await setupExpiredProfile()
  const signIn = launch()
  const original = await signIn.modelPreference(undefined, 'codex')
  expect(original).toStrictEqual({ accountKey: expect.any(String), model: null })
  const { accountKey } = original
  const session = await storage.load()
  const choice = { accountKey, model: 'code' }
  await expect(signIn.modelPreference(choice, 'codex')).rejects.toThrow()
  const list = async () => ({ status: 'success', models: [codeModel] })
  await signIn.withCodexAccess(list, { includeModels: true })
  fetchImpl.mockResolvedValueOnce(Response.json({ models: [
    { ...planModels.models[0], supported_reasoning_levels: [{ effort: 'high' }] },
  ] }))
  await signIn.listModels()
  await expect(signIn.modelPreference({ accountKey, model: 'first' }, 'codex')).rejects.toThrow()
  await expect(signIn.modelPreference(choice)).rejects.toThrow()
  await Promise.all([
    signIn.modelPreference({ accountKey, model: 'first', effort: 'high' }),
    signIn.modelPreference(choice, 'codex'),
  ])
  const restored = launch()
  expect(await restored.modelPreference()).toStrictEqual({ accountKey, model: 'first', efforts: { first: 'high' } })
  expect(await restored.modelPreference(undefined, 'codex')).toStrictEqual(choice)
  expect(readFileSync(join(directory, 'chatgpt-model-preferences.enc'), 'utf8')).toMatch(/^encrypted-\d+$/)
  await signIn.withCodexAccess(async () => ({ status: 'success', models: [] }), { includeModels: true, refresh: true })
  await expect(signIn.modelPreference(choice, 'codex')).rejects.toThrow()
  await signIn.disconnect()
  await expect(signIn.modelPreference(undefined, 'codex')).rejects.toThrow()
  await storage.save({ ...session, subject: 'another-account' })
  const other = launch()
  const second = await other.modelPreference(undefined, 'codex')
  expect(second.accountKey).not.toBe(accountKey)
  expect(second.model).toBeNull()
  await other.withCodexAccess(list, { includeModels: true })
  await expect(other.modelPreference(choice, 'codex')).rejects.toThrow()
  await storage.save(session)
  expect(await launch().modelPreference(undefined, 'codex')).toStrictEqual(choice)
})

test('saved intelligence levels are validated per model and restored only for their account', async () => {
  const { launch, storage, fetchImpl } = await setupExpiredProfile()
  const signIn = launch()
  const { accountKey } = await signIn.modelPreference()
  const session = await storage.load()
  fetchImpl.mockResolvedValueOnce(Response.json({ models: [
    { ...planModels.models[0], supported_reasoning_levels: [{ effort: 'low' }, { effort: 'medium' }] },
    { ...planModels.models[1], supported_reasoning_levels: [{ effort: 'medium' }, { effort: 'high' }] },
  ] }))
  await signIn.listModels()
  await signIn.modelPreference({ accountKey, model: 'first', effort: 'low' })
  await signIn.modelPreference({ accountKey, model: 'second', effort: 'high' })
  await signIn.modelPreference({ accountKey, model: 'first' })
  await expect(signIn.modelPreference({ accountKey, model: 'second', effort: 'low' })).rejects.toThrow()
  expect(await launch().modelPreference()).toStrictEqual({
    accountKey, model: 'first', efforts: { first: 'low', second: 'high' },
  })
  await signIn.disconnect()
  await storage.save({ ...session, subject: 'other-account' })
  expect(await launch().modelPreference()).toStrictEqual({ accountKey: expect.any(String), model: null })
})

test('encrypted model preferences survive restart and isolate accounts sharing display fields', async () => {
  const { launch, storage, directory, fetchImpl } = await setupExpiredProfile()
  const first = launch()
  const a = await first.modelPreference()
  expect(a).toStrictEqual({ accountKey: expect.any(String), model: null })
  const session = await storage.load()
  fetchImpl.mockResolvedValueOnce(Response.json(planModels))
  await first.listModels()
  await expect(first.modelPreference({ ...a, model: 'missing' })).rejects.toThrow()
  const writes = ['second', 'first'].map(model => first.modelPreference({ ...a, model }))
  const [, , latest] = await Promise.all([...writes, first.modelPreference()])
  expect(latest).toStrictEqual({ ...a, model: 'first' })
  expect(await launch().modelPreference()).toStrictEqual({ ...a, model: 'first' })
  await first.disconnect()
  await expect(first.modelPreference()).rejects.toThrow()
  await storage.save({ ...session, subject: 'other-account' })
  const second = launch()
  const b = await second.modelPreference()
  expect(b.accountKey).not.toBe(a.accountKey)
  expect(b.model).toBeNull()
  fetchImpl.mockResolvedValueOnce(Response.json(planModels))
  await second.listModels()
  await expect(second.modelPreference({ ...a, model: 'second' })).rejects.toThrow()
  await second.modelPreference({ ...b, model: 'second' })
  expect(await launch().modelPreference()).toStrictEqual({ ...b, model: 'second' })
  await second.disconnect()
  await storage.save({ ...session, scopes: ['openid'] })
  await expect(launch().modelPreference()).rejects.toThrow()
  await storage.save(session)
  expect(await launch().modelPreference()).toStrictEqual({ ...a, model: 'first' })
  expect(readFileSync(join(directory, 'chatgpt-model-preferences.enc'), 'utf8')).toMatch(/^encrypted-\d+$/)
  expect(fetchImpl).toHaveBeenCalledTimes(3)
})

test('disconnect during encryption prevents a stale preference write', async () => {
  const { launch, storage, fetchImpl, safeStorage } = await setupExpiredProfile()
  const signIn = launch()
  const original = await signIn.modelPreference()
  const session = await storage.load()
  fetchImpl.mockResolvedValueOnce(Response.json(planModels))
  await signIn.listModels()
  safeStorage.encryptStringAsync.mockImplementationOnce(async () => {
    await signIn.disconnect()
    return Buffer.from('stale')
  })
  await expect(signIn.modelPreference({ ...original, model: 'first' })).rejects.toThrow()
  await storage.save(session)
  expect(await launch().modelPreference()).toEqual(original)
})

test('local disconnect removes only the saved session and survives restart', async () => {
  const { launch, directory, expired, fetchImpl, openExternal, open } = await setupExpiredProfile()
  const chats = join(directory, 'synthetic-chats')
  writeFileSync(chats, 'keep')
  const signIn = launch()
  expect(await signIn.disconnect()).toStrictEqual({ status: 'disconnected' })
  expect(readdirSync(directory).sort()).toEqual(['chatgpt-host-id', 'chatgpt-registration.enc', 'synthetic-chats'])
  expect(await open().registration.load()).toStrictEqual({ hostId: expired.hostId, clientId: expired.clientId })
  expect(readFileSync(join(directory, 'chatgpt-host-id'), 'utf8')).toBe(expired.hostId)
  expect(readFileSync(chats, 'utf8')).toBe('keep')
  const restarted = launch()
  expect(await restarted.account()).toBeNull()
  expect(await restarted.disconnect()).toStrictEqual({ status: 'disconnected' })
  expect(fetchImpl).not.toHaveBeenCalled()
  expect(openExternal).not.toHaveBeenCalled()
})

test('failed registration migration still removes the old session', async () => {
  const { launch, safeStorage, open } = await setupExpiredProfile()
  safeStorage.encryptStringAsync.mockRejectedValueOnce(new Error('unavailable'))
  expect(await launch().disconnect()).toStrictEqual({ status: 'disconnected' })
  expect(await open().load()).toBeNull()
})

test('disconnect can remove a damaged session without decrypting it', async () => {
  const { launch, file, open } = await setupExpiredProfile()
  writeFileSync(file, 'unreadable')
  const signIn = launch()
  expect(await signIn.account()).toEqual({ status: 'storage-error' })
  expect(await signIn.disconnect()).toStrictEqual({ status: 'disconnected' })
  expect(await signIn.account()).toBeNull()
  expect(await open().load()).toBeNull()
})

test('failed refresh encryption leaves only the original encrypted session and host ID', async () => {
  const { launch, directory, file, expired, open, safeStorage } = await setupExpiredProfile()
  const before = readFileSync(file)
  safeStorage.encryptStringAsync.mockRejectedValueOnce(new Error('private encryption details'))
  expect(await launch().account()).toStrictEqual({ status: 'storage-error' })
  expect(readFileSync(file)).toEqual(before)
  expect(readdirSync(directory).sort()).toEqual(['chatgpt-host-id', 'chatgpt-session.enc'])
  expect(await open().load()).toStrictEqual(expired)
})

test.each(['basic_text', 'unknown', 'unavailable', 'exception'])('rejects %s protection without overwriting a saved connection', async backend => {
  const { storage, safeStorage } = setup()
  await storage.save(record)
  if (backend === 'unavailable') safeStorage.isAsyncEncryptionAvailable.mockReturnValue(false)
  else if (backend === 'exception') safeStorage.isAsyncEncryptionAvailable.mockImplementation(() => { throw new Error('private') })
  else safeStorage.getSelectedStorageBackend = () => backend
  expect(await storage.available()).toBe(false)
  await expect(storage.save(record)).rejects.toThrow('Could not securely save the ChatGPT connection.')
  await expect(storage.load()).rejects.toThrow('Could not unlock the saved ChatGPT connection.')
  expect(safeStorage.encryptStringAsync).toHaveBeenCalledTimes(1)
  expect(safeStorage.decryptStringAsync).not.toHaveBeenCalled()
  safeStorage.isAsyncEncryptionAvailable.mockReturnValue(true)
  delete safeStorage.getSelectedStorageBackend
  expect(await storage.load()).toEqual(record)
})

test('a damaged record cannot be mistaken for a missing connection or read as plaintext', async () => {
  const { storage, file, safeStorage } = setup()
  writeFileSync(file, JSON.stringify(record))
  await expect(storage.load()).rejects.toThrow('Could not unlock')
  safeStorage.decryptStringAsync.mockResolvedValueOnce({ result: 'null' })
  await expect(storage.load()).rejects.toThrow('Could not unlock')
  safeStorage.decryptStringAsync.mockImplementationOnce(() => { throw new Error(record.refreshToken) })
  await expect(storage.load()).rejects.toThrow(/^Could not unlock the saved ChatGPT connection\.$/)
  await storage.save(record)
  expect(await storage.load()).toEqual(record)
})

test('failed replacement cleans up the temporary encrypted file', async () => {
  const { directory, file, storage } = setup()
  mkdirSync(file)
  await expect(storage.save(record)).rejects.toThrow('Could not securely save')
  expect(readdirSync(directory)).toEqual(['chatgpt-session.enc'])
})

test('cancellation during encryption leaves the previous session intact', async () => {
  const { storage, directory, safeStorage } = setup()
  await storage.save(record)
  const controller = new AbortController()
  safeStorage.encryptStringAsync.mockImplementationOnce(async () => {
    controller.abort()
    return Buffer.from('cancelled')
  })
  await expect(storage.save(record, controller.signal)).rejects.toThrow('Could not securely save')
  expect(await storage.load()).toEqual(record)
  expect(readdirSync(directory)).toEqual(['chatgpt-session.enc'])
})
