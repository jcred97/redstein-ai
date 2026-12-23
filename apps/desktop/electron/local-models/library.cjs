const { createHash, randomUUID } = require('node:crypto')
const fs = process.versions.electron ? require('original-fs').promises : require('node:fs/promises')
const { basename, dirname, extname, isAbsolute, join, normalize } = require('node:path')
const { inspectGguf } = require('./gguf.cjs')

const libraryFile = 'local-models.json'
const llama31InstructQ4KM = '7b064f5842bf9532c91456deda288a1b672397a54fa729aa665952863033557c'
const qwen35UncensoredQ4KM = '2ca636d9e81d3d23ca9b60c234fe185d30ec082eeba69ce770fdb0c76559a4f5'

function validCategory(value) {
  return value === 'standard' || value === 'uncensored'
}

function validName(value) {
  return typeof value === 'string' && value.length <= 120 && !!value.trim() && !/[\x00-\x1f\x7f]/.test(value)
}

function validPath(file, digest) {
  if (typeof file !== 'string' || !isAbsolute(file) || file !== normalize(file)) return false
  if (digest === undefined) {
    if (extname(file).toLowerCase() !== '.gguf') return false
  } else if (!/^[a-f0-9]{64}$/.test(digest) || basename(dirname(file)) !== 'blobs' ||
      basename(file) !== 'sha256-' + digest) return false
  return process.platform !== 'win32' || (/^[a-z]:\\/i.test(file) && !file.slice(2).includes(':'))
}

function validRecord(row) {
  return row && typeof row.id === 'string' && /^[a-f0-9-]{36}$/.test(row.id) &&
    validName(row.name) && validCategory(row.category) && (validPath(row.path) || validPath(row.path, row.sha256)) &&
    Number.isSafeInteger(row.size) && row.size > 0 && typeof row.stamp === 'string' &&
    typeof row.sha256 === 'string' && /^[a-f0-9]{64}$/.test(row.sha256) &&
    typeof row.architecture === 'string' && !!row.architecture &&
    (row.quantization === undefined || typeof row.quantization === 'string') &&
    typeof row.hasChatTemplate === 'boolean'
}

async function readLibrary(directory) {
  let text
  try {
    text = await fs.readFile(join(directory, libraryFile), 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  const { version, models } = JSON.parse(text)
  if (version !== 1 || !Array.isArray(models) || !models.every(validRecord) ||
      new Set(models.map(row => row.id)).size !== models.length ||
      new Set(models.map(row => row.sha256)).size !== models.length) {
    throw new Error('Invalid local model library')
  }
  return models
}

async function saveLibrary(directory, models, signal) {
  const file = join(directory, libraryFile)
  const temporary = file + '.' + randomUUID() + '.tmp'
  await fs.mkdir(directory, { recursive: true, mode: 0o700 })
  try {
    await fs.writeFile(temporary, JSON.stringify({ version: 1, models }), { flag: 'wx', mode: 0o600, flush: true })
    signal.throwIfAborted()
    await fs.rename(temporary, file)
  } finally {
    await fs.rm(temporary, { force: true })
  }
}

function stamp(info) {
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')
}

async function fileStamp(file) {
  const info = await fs.lstat(file, { bigint: true })
  if (!info.isFile() || await fs.realpath(file) !== file) return null
  return stamp(info)
}

async function displayModel(row) {
  const { id, name, size, category, architecture, quantization, hasChatTemplate } = row
  let status
  try {
    status = await fileStamp(row.path) === row.stamp ? 'available' : 'changed'
  } catch {
    status = 'missing'
  }
  const fileName = validPath(row.path) ? basename(row.path) : 'Ollama model file'
  const model = { id, name, fileName, size, category, architecture, quantization, hasChatTemplate, status }
  if (!validPath(row.path)) model.storage = 'ollama'
  else if (category === 'standard' && status === 'available' && size === 4920739232 && row.sha256 === llama31InstructQ4KM) {
    model.redsteinStandard = true
  } else if (category === 'uncensored' && status === 'available' && size === 5627044224 && row.sha256 === qwen35UncensoredQ4KM) {
    model.redsteinUncensored = true
  }
  return model
}

function previewOllama(file, signal, digest) {
  return inspectModel(file, signal, digest, true)
}

async function inspectModel(file, signal, digest, preview = false) {
  if (!validPath(file, digest)) return { error: 'Choose a local .gguf file.' }
  const path = await fs.realpath(file)
  if (!validPath(path, digest) || (process.platform === 'win32' ? path.toLowerCase() !== file.toLowerCase() : path !== file)) {
    return { error: 'Choose the original local GGUF file instead of a link.' }
  }
  const initial = await fileStamp(path)
  if (!initial) return { error: 'Choose a regular GGUF file.' }
  const handle = await fs.open(path, 'r')
  try {
    const info = await handle.stat({ bigint: true })
    const size = Number(info.size)
    if (stamp(info) !== initial || !Number.isSafeInteger(size)) throw new Error('Invalid file')
    const metadata = await inspectGguf(handle, size).catch(() => null)
    if (!metadata) return { error: 'Choose a valid, supported single-file GGUF model.' }
    if (preview) return { ...metadata, size, stamp: initial }
    const hash = createHash('sha256')
    const buffer = Buffer.allocUnsafe(1024 * 1024)
    let position = 0
    while (position < size) {
      signal.throwIfAborted()
      const { bytesRead } = await handle.read(buffer, 0, Math.min(size - position, buffer.length), position)
      if (!bytesRead) throw new Error('Unexpected end of file')
      hash.update(buffer.subarray(0, bytesRead))
      position += bytesRead
    }
    if (stamp(await handle.stat({ bigint: true })) !== initial || await fileStamp(path) !== initial) {
      return { error: 'The model changed during verification. Select the file again.' }
    }
    const label = validName(metadata.name) ? metadata.name : basename(path, extname(path))
    const name = label.replace(/[\x00-\x1f\x7f]/g, '').trim().slice(0, 120) || 'GGUF model'
    const sha256 = hash.digest('hex')
    if (digest !== undefined && digest !== sha256) {
      return { error: 'The model file does not match its Ollama manifest. Check the model in Ollama.' }
    }
    return { ...metadata, name, path, size, stamp: initial, sha256 }
  } finally {
    await handle.close()
  }
}

module.exports = { readLibrary, saveLibrary, inspectModel, previewOllama, displayModel, fileStamp, validCategory, validName }
