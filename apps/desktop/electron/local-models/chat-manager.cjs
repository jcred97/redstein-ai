const { randomUUID } = require('node:crypto')
const fs = require('node:fs/promises')
const { dirname, extname, join } = require('node:path')
const { chatCatalog, installIds, projectorEntry } = require('./chat-catalog.cjs')
const { inspectGguf } = require('./gguf.cjs')
const { downloadVerified } = require('./image-download.cjs')
const { displayModel, inspectModel, readLibrary, saveLibrary } = require('./library.cjs')
const { localPath } = require('./model-paths.cjs')
const { createProjectorFiles } = require('./projector-files.cjs')

const conflict = 'A different model already uses this location. Redstein left it unchanged.'
const checkFolder = 'Check the installation folder and retry.'
class InstallError extends Error {}

async function ensureFolder(folder) {
  if (!localPath(folder, true)) await fs.mkdir(folder)
  if (!localPath(folder, true)) throw new InstallError(checkFolder)
}

async function checkChatFile(source, bytes) {
  const handle = await fs.open(source, 'r')
  try {
    await inspectGguf(handle, bytes)
  } catch {
    throw new InstallError('Invalid GGUF download. Retry the installation.')
  } finally {
    await handle.close()
  }
}

function createChatManager({ directory, profile, runtime, catalog = chatCatalog }) {
  const projectors = createProjectorFiles(directory)
  const entries = Object.entries(catalog)
  const choices = entries.map(([id, entry]) => ({
    id, category: entry.category, label: entry.setupName ?? entry.modelName, name: entry.name, isDefault: entry.isDefault === true,
  }))
  let pending, controller, active, error
  let revision = 0
  let closed = false

  async function inspect(models, entry) {
    const row = models.find(model => model.sha256 === entry.sha256)
    if (!row) return { registered: false }
    const { status } = await displayModel(row)
    const registered = status === 'available' && row.category === entry.category && row.size === entry.bytes &&
      extname(row.path).toLowerCase() === '.gguf'
    return { registered, row, status }
  }

  async function status() {
    const requestedAt = revision
    const registered = Object.fromEntries(entries.map(([id]) => [id, false]))
    const snapshot = {
      directory, choices, registered, installed: {}, downloadBytes: {}, projectors: {}, active: active && { ...active }, error,
    }
    try {
      const models = await readLibrary(profile)
      for (const [id, entry] of entries) registered[id] = (await inspect(models, entry)).registered
    } catch {
      snapshot.error = 'Could not read the model library. Check your Redstein profile.'
    }
    for (const [id, entry] of entries) {
      snapshot.installed[id] = registered[id]
      snapshot.downloadBytes[id] = registered[id] ? 0 : entry.bytes
      if (!entry.projector) continue
      const projector = await projectors.status(entry.projector, !!snapshot.active)
      snapshot.projectors[id] = projector
      if (projector.state !== 'verified') {
        snapshot.installed[id] = false
        snapshot.downloadBytes[id] += projector.bytes
      }
    }
    return requestedAt === revision ? snapshot : status()
  }

  async function checkSpace(bytes) {
    await ensureFolder(directory)
    const space = await fs.statfs(directory)
    if (space.bavail * space.bsize < bytes) throw new InstallError('Free more disk space on the Redstein drive and retry.')
  }

  async function download(entry, file, signal, checkSource) {
    const folder = dirname(file)
    if (!localPath(folder, true)) throw new InstallError(checkFolder)
    const stage = await fs.mkdtemp(join(folder, '.install-'))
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
      await checkSource(source, entry.bytes)
      signal.throwIfAborted()
      const info = localPath(source)
      if (!info || info.nlink !== 1 || info.size !== entry.bytes || !localPath(folder, true)) throw new InstallError(checkFolder)
      await fs.link(source, file)
    } finally {
      await fs.rm(stage, { recursive: true, force: true, maxRetries: 3 })
    }
  }

  async function planModel(models, entry) {
    const { registered, row, status } = await inspect(models, entry)
    if (registered) return { row }
    if (row && (row.category !== entry.category || status !== 'missing')) {
      throw new InstallError('This model is already registered. Check its category and file in the local library.')
    }
    if (row && runtime?.status().id === row.id) throw new InstallError('Unload this model before repairing its entry.')
    const file = join(directory, entry.filename)
    if (models.some(item => item !== row && item.path.toLowerCase() === file.toLowerCase())) throw new InstallError(conflict)
    const existing = localPath(directory, true) && localPath(file)
    if (existing && (existing.size !== entry.bytes || existing.nlink !== 1)) throw new InstallError(conflict)
    return { row, file, downloadNeeded: !existing }
  }

  async function registerModel(models, entry, { row, file, downloadNeeded }, signal) {
    if (!file) return row
    if (downloadNeeded) await download(entry, file, signal, checkChatFile)
    signal.throwIfAborted()
    Object.assign(active, { phase: 'Checking ' + entry.name, received: 0, total: 0 })
    const verified = await inspectModel(file, signal)
    if (verified.sha256 !== entry.sha256 || verified.size !== entry.bytes) throw new InstallError(conflict)
    const model = row ?? { id: randomUUID(), name: entry.name, category: entry.category }
    Object.assign(model, verified, { name: model.name })
    if (!row) models.push(model)
    await saveLibrary(profile, models, signal)
    return model
  }

  async function checkProjector(entry, signal, required) {
    signal.throwIfAborted()
    Object.assign(active, { phase: 'Verifying ' + entry.name, received: 0, total: 0 })
    const state = await projectors.inspect(entry, signal).catch(() => 'invalid')
    signal.throwIfAborted()
    if (state === 'invalid') throw new InstallError('The existing projector failed verification. Redstein left it unchanged.')
    if (required && state === 'missing') {
      throw new InstallError('The vision projector is missing. Select the model and choose Install selected to finish setup.')
    }
    return state === 'verified'
  }

  async function checkRegistration(row, entry) {
    const { registered, row: current } = await inspect(await readLibrary(profile), entry)
    if (!registered || current.id !== row.id || current.path !== row.path || current.stamp !== row.stamp) {
      throw new InstallError('The chat model changed during installation. Check the library and try again.')
    }
  }

  async function planProjector(models, projector, signal) {
    if (!projector) return
    const file = join(projectors.folder, projector.filename)
    if (models.some(item => item.path.toLowerCase() === file.toLowerCase())) throw new InstallError(conflict)
    if (!await checkProjector(projector, signal, false)) return file
  }

  async function run(ids, signal) {
    const models = await readLibrary(profile)
    const plan = []
    let bytes = 0
    for (const id of ids) {
      signal.throwIfAborted()
      const entry = catalog[id]
      const model = await planModel(models, entry)
      const projectorFile = await planProjector(models, entry.projector, signal)
      if (!model.file && !projectorFile) continue
      if (model.downloadNeeded) bytes += entry.bytes
      if (projectorFile) bytes += entry.projector.bytes
      plan.push({ entry, model, projectorFile })
    }
    if (bytes) await checkSpace(bytes)
    for (const { entry, model, projectorFile } of plan) {
      signal.throwIfAborted()
      const row = await registerModel(models, entry, model, signal)
      signal.throwIfAborted()
      if (!entry.projector) continue
      if (projectorFile) {
        await checkRegistration(row, entry)
        await ensureFolder(projectors.folder)
        await download(entry.projector, projectorFile, signal, () => checkRegistration(row, entry))
      }
      await checkProjector(entry.projector, signal, true)
    }
  }

  function start(target, verifyOnly = false) {
    const projector = verifyOnly && projectorEntry(target, catalog)
    const ids = !verifyOnly && installIds(target, catalog)
    if (closed || pending || (!ids && !projector)) return status()
    revision++
    error = undefined
    active = { target, phase: 'Preparing installation', received: 0, total: 0 }
    if (verifyOnly) active.projector = 'verify'
    controller = new AbortController()
    const { signal } = controller
    const task = verifyOnly ? checkProjector(projector, signal, true) : run(ids, signal)
    pending = task.catch(failure => {
      if (signal.aborted) return
      if (failure instanceof InstallError) error = failure.message
      else if (failure.code === 'ENOSPC') error = 'Free more disk space on the Redstein drive and retry.'
      else if (failure.code === 'EEXIST') error = conflict
      else if (failure.code === 'INTEGRITY') error = 'File verification failed. Retry the download.'
      else if (['EPERM', 'EACCES', 'EROFS'].includes(failure.code)) error = 'Redstein needs a writable installation folder. No alternate location was used.'
      else error = active.phase + ' failed. Check your connection and installation folder, then retry.'
    }).finally(() => {
      active = pending = controller = undefined
      revision++
    })
    return status()
  }

  async function cancel() {
    controller?.abort()
    await pending
  }

  return {
    status, cancel, isBusy: () => !!pending,
    install: target => start(target),
    verifyProjector: target => start(target, true),
    stop() { closed = true; return Promise.all([cancel(), projectors.stop()]) },
  }
}

module.exports = { createChatManager }
