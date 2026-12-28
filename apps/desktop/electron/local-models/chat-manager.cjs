const { randomUUID } = require('node:crypto')
const fs = require('node:fs/promises')
const { dirname, extname, join } = require('node:path')
const { chatCatalog } = require('./chat-catalog.cjs')
const { inspectGguf } = require('./gguf.cjs')
const { downloadVerified } = require('./image-download.cjs')
const { displayModel, inspectModel, readLibrary, saveLibrary } = require('./library.cjs')
const { localPath } = require('./model-paths.cjs')
const { createProjectorFiles } = require('./projector-files.cjs')

const categories = ['standard', 'uncensored']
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
  const downloadBytes = Object.fromEntries(categories.map(key => [key, catalog[key].bytes]))
  const projectors = createProjectorFiles(directory)
  let pending, controller, active, error
  let revision = 0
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

  async function status(includeProjectors = false) {
    const requestedAt = revision
    const installed = { standard: false, uncensored: false }
    const snapshot = { directory, downloadBytes, installed, active: active && { ...active }, error }
    try {
      const models = await readLibrary(profile)
      for (const key of categories) installed[key] = (await inspect(models, key)).installed
    } catch {
      snapshot.error = 'Could not read the model library. Check your Redstein profile.'
    }
    if (includeProjectors) {
      snapshot.projectors = {}
      for (const key of categories) {
        snapshot.projectors[key] = await projectors.status(catalog[key].projector, !!snapshot.active)
      }
      if (!snapshot.active && revision !== requestedAt) return status(true)
    }
    return snapshot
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
    await checkSpace(bytes)

    for (const { category, row, entry, file, existing } of plan) {
      signal.throwIfAborted()
      if (!existing) await download(entry, file, signal, checkChatFile)
      signal.throwIfAborted()
      Object.assign(active, { phase: 'Checking ' + entry.name, received: 0, total: 0 })
      const verified = await inspectModel(file, signal)
      if (verified.sha256 !== entry.sha256 || verified.size !== entry.bytes) throw new InstallError(conflict)
      if (row) Object.assign(row, verified, { name: row.name })
      else models.push({ ...verified, id: randomUUID(), name: entry.name, category })
      await saveLibrary(profile, models, signal)
    }
  }

  async function runProjector(category, signal, verifyOnly) {
    const model = catalog[category]
    const entry = model.projector
    const file = join(projectors.folder, entry.filename)
    let row
    if (!verifyOnly) {
      const models = await readLibrary(profile)
      const base = await inspect(models, category)
      if (!base.installed) throw new InstallError('Install or relink ' + model.name + ' before adding its vision projector.')
      if (models.some(item => item.path.toLowerCase() === file.toLowerCase())) throw new InstallError(conflict)
      row = base.row
    }
    signal.throwIfAborted()
    active.phase = 'Verifying ' + entry.name
    const state = await projectors.inspect(entry, signal).catch(() => 'invalid')
    signal.throwIfAborted()
    if (state === 'verified') return
    if (state === 'invalid') throw new InstallError('The existing projector failed verification. Redstein left it unchanged.')
    if (verifyOnly) throw new InstallError('The vision projector is missing. Install it and try again.')
    await checkSpace(entry.bytes)
    await ensureFolder(projectors.folder)
    await download(entry, file, signal, async () => {
      if ((await displayModel(row)).status !== 'available') {
        throw new InstallError('The chat model changed during installation. Check the library and try again.')
      }
    })
  }

  function start(target, projector) {
    const verifyOnly = projector === 'verify'
    const valid = categories.includes(target) || (!projector && target === 'all')
    if (closed || pending || !valid) return status(!!projector)
    revision++
    error = undefined
    active = { target, phase: 'Preparing installation', received: 0, total: 0 }
    if (projector) active.projector = projector
    if (verifyOnly) active.phase = 'Verifying ' + catalog[target].projector.name
    controller = new AbortController()
    const { signal } = controller
    const task = projector ? runProjector(target, signal, verifyOnly) : run(target, signal)
    pending = task.catch(failure => {
      if (signal.aborted) return
      if (failure instanceof InstallError) error = failure.message
      else if (failure.code === 'ENOSPC') error = 'Free more disk space on the Redstein drive and retry.'
      else if (failure.code === 'EEXIST') error = conflict
      else if (failure.code === 'INTEGRITY') error = 'File verification failed. Retry the download.'
      else if (['EPERM', 'EACCES', 'EROFS'].includes(failure.code)) error = 'Redstein needs a writable installation folder. No alternate location was used.'
      else error = active.phase + ' failed. Check your connection and installation folder, then retry.'
    }).finally(() => { active = pending = controller = undefined })
    return status(!!projector)
  }

  async function cancel() {
    controller?.abort()
    await pending
  }

  return {
    status, cancel, isBusy: () => !!pending,
    install: target => start(target),
    installProjector: target => start(target, 'install'),
    verifyProjector: target => start(target, 'verify'),
    stop() { closed = true; return Promise.all([cancel(), projectors.stop()]) },
  }
}

module.exports = { createChatManager }
