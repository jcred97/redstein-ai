const { extname, join } = require('node:path')
const { chatCatalog } = require('./chat-catalog.cjs')
const downloads = require('./image-download.cjs')
const { fileStamp } = require('./library.cjs')
const { localPath } = require('./model-paths.cjs')

async function checkFile(directory, entry, signal, previous) {
  const folder = join(directory, 'vision')
  const file = join(folder, entry.filename)
  const info = localPath(directory, true) && localPath(folder, true) && localPath(file)
  if (!info || info.nlink !== 1 || info.size !== entry.bytes) return { state: info ? 'invalid' : 'missing' }
  const stamp = await fileStamp(file)
  if (!stamp) return { state: 'invalid' }
  if (previous?.stamp === stamp) return previous
  const valid = await downloads.verifyFile(entry, file, signal)
  if (stamp !== await fileStamp(file)) return { state: 'invalid' }
  return { state: valid ? 'verified' : 'invalid', stamp }
}

async function verifyVisionProjector(directory, model, signal) {
  const match = chatCatalog[model.category]
  if (!match || match.bytes !== model.size || match.sha256 !== model.sha256 || extname(model.path).toLowerCase() !== '.gguf') {
    return { error: 'Vision requires the matching Gemma or Qwen default in its original category.' }
  }
  const entry = match.projector
  const result = await checkFile(directory, entry, signal).catch(() => ({ state: 'invalid' }))
  signal.throwIfAborted()
  if (result.state === 'missing') {
    return { error: 'The vision projector is missing. Select this model in Local settings and choose Install selected to finish setup.' }
  }
  if (result.state !== 'verified') return { error: 'The vision projector failed verification. Check it in Local settings.' }
  const path = join(directory, 'vision', entry.filename)
  return {
    path, bytes: entry.bytes,
    async matches(current) {
      return current.id === model.id && current.category === model.category && current.sha256 === model.sha256 &&
        current.size === model.size && current.path === model.path && current.stamp === model.stamp &&
        localPath(path)?.nlink === 1 && await fileStamp(path) === result.stamp
    },
  }
}

function createProjectorFiles(directory) {
  const folder = join(directory, 'vision')
  const cache = new Map()
  const checks = new Map()
  const closing = new AbortController()

  async function inspect(entry, signal) {
    const result = await checkFile(directory, entry, signal ?? closing.signal, !signal && cache.get(entry))
    cache.set(entry, result)
    return result.state
  }

  async function status(entry, busy) {
    const { filename, bytes } = entry
    if (busy) return { filename, bytes, state: cache.get(entry)?.state ?? 'missing' }
    if (!checks.has(entry)) {
      const check = inspect(entry).catch(() => 'invalid').finally(() => checks.delete(entry))
      checks.set(entry, check)
    }
    return { filename, bytes, state: await checks.get(entry) }
  }

  async function stop() {
    closing.abort()
    await Promise.all(checks.values())
  }

  return { folder, inspect, status, stop }
}

module.exports = { createProjectorFiles, verifyVisionProjector }
