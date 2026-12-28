const { join } = require('node:path')
const downloads = require('./image-download.cjs')
const { fileStamp } = require('./library.cjs')
const { localPath } = require('./model-paths.cjs')

function createProjectorFiles(directory) {
  const folder = join(directory, 'vision')
  const cache = new Map()
  const checks = new Map()
  const closing = new AbortController()

  async function inspect(entry, signal) {
    const file = join(folder, entry.filename)
    const info = localPath(directory, true) && localPath(folder, true) && localPath(file)
    if (!info || info.nlink !== 1 || info.size !== entry.bytes) {
      cache.delete(entry)
      return info ? 'invalid' : 'missing'
    }
    const before = await fileStamp(file)
    if (!before) return 'invalid'
    const previous = cache.get(entry)
    if (!signal && previous?.stamp === before) return previous.state

    const valid = await downloads.verifyFile(entry, file, signal ?? closing.signal)
    if (before !== await fileStamp(file)) return 'invalid'
    const state = valid ? 'verified' : 'invalid'
    cache.set(entry, { stamp: before, state })
    return state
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

module.exports = { createProjectorFiles }
