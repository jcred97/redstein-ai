const fs = require('node:fs')
const path = require('node:path')
const { imageCatalog } = require('./image-catalog.cjs')
const downloads = require('./image-download.cjs')

const portable = 'ComfyUI_windows_portable'
const receipt = '.redstein-comfy.json'
const checkpoints = path.join('ComfyUI', 'models', 'checkpoints')
const required = [path.join('python_embeded', 'python.exe'), path.join('ComfyUI', 'main.py')]

function installLocation(packaged, executable, desktop) {
  return path.join(packaged ? path.dirname(executable) : desktop, 'image-models')
}

function localPath(file, folder = false) {
  const info = fs.lstatSync(file, { throwIfNoEntry: false })
  if (!info) return false
  if ((folder ? !info.isDirectory() : !info.isFile()) || fs.realpathSync.native(file) !== file) {
    throw new Error('Unexpected installation path')
  }
  return info
}

function ready(root, entry) {
  if (!localPath(root, true) || !localPath(path.join(root, receipt))) return false
  const saved = JSON.parse(fs.readFileSync(path.join(root, receipt), 'utf8'))
  return saved.sha256 === entry.sha256 && required.every(file => localPath(path.join(root, file))) &&
    !!localPath(path.join(root, checkpoints), true)
}

function createImageManager({ directory, externalRoot, catalog = imageCatalog, transfer = downloads }) {
  const root = path.join(directory, portable)
  const downloadBytes = Object.fromEntries(Object.entries(catalog).map(([id, entry]) => [id, entry.bytes]))
  let active, pending, controller, error
  let closed = false

  function inspect() {
    const installed = { comfy: false, sdxl: false, sd15: false }
    if (!localPath(directory, true) || !localPath(root, true)) return installed
    if (!ready(root, catalog.comfy)) throw new Error('Invalid managed installation')
    installed.comfy = true
    for (const id of ['sdxl', 'sd15']) {
      installed[id] = localPath(path.join(root, checkpoints, catalog[id].filename))?.size === catalog[id].bytes
    }
    return installed
  }

  const startRoot = (() => {
    try { return inspect().comfy ? root : externalRoot } catch { return externalRoot }
  })()

  function status() {
    const base = { directory, downloadBytes, external: !!externalRoot && startRoot !== root }
    try {
      const installed = inspect()
      return { ...base, installed, active: active && { ...active }, error,
        restartRequired: installed.comfy && startRoot !== root }
    } catch {
      return { ...base, installed: { comfy: false, sdxl: false, sd15: false },
        error: 'The installation folder is incomplete or redirected. Check it before retrying.' }
    }
  }

  async function run(target, signal) {
    const installed = inspect()
    if (!localPath(directory, true)) await fs.promises.mkdir(directory)
    localPath(directory, true)
    const stage = await fs.promises.mkdtemp(path.join(directory, '.install-'))
    try {
      const destination = installed.comfy ? root : path.join(stage, 'unpacked', portable)
      const models = target === 'all' ? ['sdxl', 'sd15'] : target === 'comfy' ? [] : [target]
      const needed = ['comfy', ...models].filter(id => !installed[id])
      const space = await fs.promises.statfs(directory)
      const bytes = needed.reduce((sum, id) => sum + catalog[id].bytes, 0)
      if (space.bavail * space.bsize < bytes + (installed.comfy ? 0 : 10 * 1024 ** 3)) {
        throw Object.assign(new Error(), { code: 'ENOSPC' })
      }
      async function download(entry) {
        signal.throwIfAborted()
        const file = path.join(stage, entry.filename)
        Object.assign(active, { phase: 'Downloading ' + entry.name, received: 0, total: entry.bytes })
        await transfer.downloadVerified(entry, file, signal, received => {
          active.received = received
          if (received === entry.bytes) active.phase = 'Verifying ' + entry.name
        })
        signal.throwIfAborted()
        return file
      }
      if (!installed.comfy) {
        const archive = await download(catalog.comfy)
        active.phase = 'Extracting ComfyUI'
        await fs.promises.mkdir(path.dirname(destination))
        await transfer.extractComfy(archive, path.dirname(destination), signal)
        signal.throwIfAborted()
        if (!localPath(destination, true) || !required.every(file => localPath(path.join(destination, file))) ||
            !localPath(path.join(destination, checkpoints), true)) throw new Error('Incomplete archive')
        await fs.promises.writeFile(path.join(destination, receipt),
          JSON.stringify({ sha256: catalog.comfy.sha256 }), { flag: 'wx' })
      }
      for (const id of models) {
        const entry = catalog[id]
        const file = path.join(destination, checkpoints, entry.filename)
        if (localPath(file)) {
          active.phase = 'Verifying ' + entry.name
          if (!await transfer.verifyFile(entry, file, signal)) throw Object.assign(new Error(), { code: 'EEXIST' })
        } else {
          const source = await download(entry)
          if (!localPath(path.dirname(file), true)) throw new Error('Missing checkpoint directory')
          await fs.promises.link(source, file)
        }
      }
      signal.throwIfAborted()
      if (!installed.comfy) await fs.promises.rename(destination, root)
    } finally {
      await fs.promises.rm(stage, { recursive: true, force: true, maxRetries: 3 })
    }
  }

  function install(target) {
    if (closed || pending || !['comfy', 'sdxl', 'sd15', 'all'].includes(target)) return status()
    error = undefined
    active = { target, phase: 'Preparing installation', received: 0, total: 0 }
    controller = new AbortController()
    const { signal } = controller
    pending = run(target, signal).catch(failure => {
      if (signal.aborted) return
      if (failure.code === 'ENOSPC') error = 'Free more disk space on the Redstein drive and retry.'
      else if (failure.code === 'EEXIST') error = 'A different file already exists. Redstein left it unchanged.'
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

  return { root: startRoot, status, install, cancel, stop() { closed = true; return cancel() } }
}

module.exports = { createImageManager, installLocation }
