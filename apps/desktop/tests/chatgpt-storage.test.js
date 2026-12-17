import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'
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
