const { createHash } = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const { checkedPng, maxPngBytes } = require('./image-generation.cjs')

const maxReference = 32 * 1024

async function available(safeStorage) {
  try {
    return await safeStorage.isAsyncEncryptionAvailable() &&
      !['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend?.())
  } catch {
    return false
  }
}

function digest(png) {
  return createHash('sha256').update(png).digest('hex')
}

async function seal(safeStorage, chatId, turnId, file, png) {
  const record = { chatId, turnId, file, sha256: digest(png) }
  const bytes = await safeStorage.encryptStringAsync(JSON.stringify(record))
  if (!Buffer.isBuffer(bytes) || bytes.length < 32 || bytes.length > maxReference) throw new Error('Invalid reference')
  return bytes.toString('base64')
}

async function load(safeStorage, chatId, turnId, reference) {
  if (typeof reference !== 'string' || reference.length > 4 * Math.ceil(maxReference / 3)) return
  const bytes = Buffer.from(reference, 'base64')
  if (bytes.length < 32 || bytes.length > maxReference || bytes.toString('base64') !== reference) return
  const { result } = await safeStorage.decryptStringAsync(bytes)
  const saved = JSON.parse(result)
  const file = saved.file
  if (saved.chatId !== chatId || saved.turnId !== turnId || typeof file !== 'string' ||
      !path.isAbsolute(file) || !/^Redstein_[a-f0-9-]{36}\.png$/.test(path.basename(file)) ||
      await fs.realpath(file) !== file) return
  const handle = await fs.open(file, 'r')
  try {
    const info = await handle.stat()
    if (!info.isFile() || info.size > maxPngBytes || info.nlink !== 1) return
    const png = await handle.readFile()
    if (digest(png) !== saved.sha256) return
    return checkedPng(png).toString('base64')
  } finally {
    await handle.close()
  }
}

module.exports = { available, seal, load }
