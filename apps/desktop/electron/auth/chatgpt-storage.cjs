const { randomUUID } = require('node:crypto')
const { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } = require('node:fs')
const { join } = require('node:path')

function createChatGPTStorage(options) {
  return {
    ...encryptedFile(options, 'chatgpt-session.enc'),
    registration: encryptedFile(options, 'chatgpt-registration.enc'),
    preferences: encryptedFile(options, 'chatgpt-model-preferences.enc'),
  }
}

function encryptedFile({ directory, safeStorage }, filename) {
  const file = join(directory, filename)

  async function available() {
    try {
      if (!await safeStorage.isAsyncEncryptionAvailable()) return false
      const backend = safeStorage.getSelectedStorageBackend?.()
      return backend !== 'basic_text' && backend !== 'unknown'
    } catch {
      return false
    }
  }

  async function load() {
    let encrypted
    try {
      encrypted = readFileSync(file)
    } catch (error) {
      if (error.code === 'ENOENT') return null
      throw new Error('Could not read the saved ChatGPT connection.')
    }
    try {
      if (!await available()) throw new Error('Encryption unavailable')
      const { result } = await safeStorage.decryptStringAsync(encrypted)
      const record = JSON.parse(result)
      if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('Invalid record')
      return record
    } catch {
      throw new Error('Could not unlock the saved ChatGPT connection.')
    }
  }

  async function save(record, signal, checkCurrent) {
    const temporary = file + '.' + randomUUID() + '.tmp'
    try {
      if (!await available()) throw new Error('Encryption unavailable')
      const encrypted = await safeStorage.encryptStringAsync(JSON.stringify(record))
      if (!Buffer.isBuffer(encrypted) || !encrypted.length) throw new Error('Encryption failed')
      mkdirSync(directory, { recursive: true, mode: 0o700 })
      writeFileSync(temporary, encrypted, { flag: 'wx', mode: 0o600, flush: true })
      signal?.throwIfAborted()
      checkCurrent?.()
      renameSync(temporary, file)
    } catch {
      try { rmSync(temporary, { force: true }) } catch {}
      throw new Error('Could not securely save the ChatGPT connection.')
    }
  }

  function remove() {
    rmSync(file, { force: true })
  }

  return { available, load, save, remove }
}

module.exports = { createChatGPTStorage }
