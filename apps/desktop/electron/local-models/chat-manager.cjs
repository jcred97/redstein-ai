const { randomUUID } = require('node:crypto')
const fs = require('node:fs/promises')
const { extname, join } = require('node:path')
const { chatCatalog } = require('./chat-catalog.cjs')
const { inspectGguf } = require('./gguf.cjs')
const { downloadVerified } = require('./image-download.cjs')
const { displayModel, inspectModel, readLibrary, saveLibrary } = require('./library.cjs')
const { localPath } = require('./model-paths.cjs')

const categories = ['standard', 'uncensored']
const conflict = 'A different model already uses this location. Redstein left it unchanged.'
const checkFolder = 'Check the installation folder and retry.'
class InstallError extends Error {}

function createChatManager({ directory, profile, runtime, catalog = chatCatalog }) {
  const downloadBytes = Object.fromEntries(categories.map(key => [key, catalog[key].bytes]))
  let pending, controller, active, error
  let closed = false

  async function inspect(models, category) {
    const entry = catalog[category]
    const row = models.find(model => model.sha256 === entry.sha256)
    if (!row) return { installed: false }
    const { status } = await displayModel(row)
    const installed = status === 'available' && row.category === category && row.size === entry.bytes &&
      extname(row.path).toLowerCase() === '.gguf'
    return { installed, row, status }
  }

  async function status() {
    const installed = { standard: false, uncensored: false }
    const snapshot = { directory, downloadBytes, installed, active: active && { ...active }, error }
    try {
      const models = await readLibrary(profile)
      for (const key of categories) installed[key] = (await inspect(models, key)).installed
    } catch {
      snapshot.error = 'Could not read the model library. Check your Redstein profile.'
    }
    return snapshot
  }

  async function download(entry, file, signal) {
    if (!localPath(directory, true)) throw new InstallError(checkFolder)
    const stage = await fs.mkdtemp(join(directory, '.install-'))
    try {
      signal.throwIfAborted()
      if (!localPath(stage, true)) throw new InstallError(checkFolder)
      const source = join(stage, entry.filename)
      Object.assign(active, { phase: 'Downloading ' + entry.name, received: 0, total: entry.bytes })
      await downloadVerified(entry, source, signal, received => {
        active.received = received
        if (received === entry.bytes) active.phase = 'Verifying ' + entry.name
      })
      signal.throwIfAborted()
      const handle = await fs.open(source, 'r')
      try {
        await inspectGguf(handle, entry.bytes)
      } catch {
        throw new InstallError('Invalid GGUF download. Retry the installation.')
      } finally {
        await handle.close()
      }
      signal.throwIfAborted()
      if (!localPath(source) || !localPath(directory, true)) throw new InstallError(checkFolder)
      await fs.link(source, file)
    } finally {
      await fs.rm(stage, { recursive: true, force: true, maxRetries: 3 })
    }
  }

  async function run(target, signal) {
    const models = await readLibrary(profile)
    const plan = []
    let bytes = 0
    for (const category of target === 'all' ? categories : [target]) {
      signal.throwIfAborted()
      const { installed, row, status } = await inspect(models, category)
      if (installed) continue
      if (row && (row.category !== category || status !== 'missing')) {
        throw new InstallError('This model is already registered. Check its category and file in the local library.')
      }
      if (row && runtime?.status().id === row.id) throw new InstallError('Unload this model before repairing its entry.')
      const entry = catalog[category]
      const file = join(directory, entry.filename)
      if (models.some(item => item !== row && item.path.toLowerCase() === file.toLowerCase())) throw new InstallError(conflict)
      const existing = localPath(directory, true) && localPath(file)
      if (existing && existing.size !== entry.bytes) throw new InstallError(conflict)
      if (!existing) bytes += entry.bytes
      plan.push({ category, row, entry, file, existing })
    }
    if (!plan.length) return
    signal.throwIfAborted()
    if (!localPath(directory, true)) await fs.mkdir(directory)
    if (!localPath(directory, true)) throw new InstallError(checkFolder)
    const space = await fs.statfs(directory)
    if (space.bavail * space.bsize < bytes) throw new InstallError('Free more disk space on the Redstein drive and retry.')

    for (const { category, row, entry, file, existing } of plan) {
      signal.throwIfAborted()
      if (!existing) await download(entry, file, signal)
      signal.throwIfAborted()
      Object.assign(active, { phase: 'Checking ' + entry.name, received: 0, total: 0 })
      const verified = await inspectModel(file, signal)
      if (verified.sha256 !== entry.sha256 || verified.size !== entry.bytes) throw new InstallError(conflict)
      if (row) Object.assign(row, verified, { name: row.name })
      else models.push({ ...verified, id: randomUUID(), name: entry.name, category })
      await saveLibrary(profile, models, signal)
    }
  }

  function install(target) {
    if (closed || pending || (target !== 'all' && !categories.includes(target))) return status()
    error = undefined
    active = { target, phase: 'Preparing installation', received: 0, total: 0 }
    controller = new AbortController()
    const { signal } = controller
    pending = run(target, signal).catch(failure => {
      if (signal.aborted) return
      if (failure instanceof InstallError) error = failure.message
      else if (failure.code === 'ENOSPC') error = 'Free more disk space on the Redstein drive and retry.'
      else if (failure.code === 'EEXIST') error = conflict
      else if (failure.code === 'INTEGRITY') error = 'File verification failed. Retry the download.'
      else if (['EPERM', 'EACCES', 'EROFS'].includes(failure.code)) error = 'Redstein needs a writable installation folder. No alternate location was used.'
      else error = active.phase + ' failed. Check your connection and installation folder, then retry.'
    }).finally(() => { active = pending = controller = undefined })
    return status()
  }

  async function cancel() {
    controller?.abort()
    await pending
  }

  return { status, install, cancel, isBusy: () => !!pending, stop() { closed = true; return cancel() } }
}

module.exports = { createChatManager }
