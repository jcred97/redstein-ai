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
  const { launch, directory, expired, fetchImpl, openExternal } = await setupExpiredProfile()
  const chats = join(directory, 'synthetic-chats')
  writeFileSync(chats, 'keep')
  const signIn = launch()
  expect(await signIn.disconnect()).toStrictEqual({ status: 'disconnected' })
  expect(readdirSync(directory).sort()).toEqual(['chatgpt-host-id', 'synthetic-chats'])
  expect(readFileSync(join(directory, 'chatgpt-host-id'), 'utf8')).toBe(expired.hostId)
  expect(readFileSync(chats, 'utf8')).toBe('keep')
  const restarted = launch()
  expect(await restarted.account()).toBeNull()
  expect(await restarted.disconnect()).toStrictEqual({ status: 'disconnected' })
  expect(fetchImpl).not.toHaveBeenCalled()
  expect(openExternal).not.toHaveBeenCalled()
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
