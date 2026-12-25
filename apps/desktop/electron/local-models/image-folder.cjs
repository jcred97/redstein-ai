const { randomUUID } = require('node:crypto')
const fs = require('node:fs/promises')
const path = require('node:path')
const { configuredRoot } = require('./comfy-runtime.cjs')
const reference = require('./image-reference.cjs')

const modes = ['database', 'both', 'folder']

function localFolder(folder) {
  return typeof folder === 'string' && path.isAbsolute(folder) &&
    (process.platform !== 'win32' || (/^[a-z]:[\\/]/i.test(folder) && !folder.slice(2).includes(':')))
}

function registerImageFolder({ ipcMain, window, dialog, directory, safeStorage }) {
  const root = configuredRoot(directory)
  const fallback = root ? path.join(root, 'ComfyUI', 'output') : ''
  const preference = directory && path.join(directory, 'image-folder.json')
  function settings(mode, folder) {
    return {
      mode, folder: folder || fallback, custom: !!folder,
      ...(mode === 'folder' && !fallback && { canReset: false }),
    }
  }
  const defaults = settings('database')

  async function validate(folder) {
    const actual = await fs.realpath(folder)
    if (!localFolder(actual)) throw new Error('Choose a local folder')
    if (root) {
      const portable = await fs.realpath(root).catch(() => root)
      const relative = path.relative(path.join(portable, 'ComfyUI', 'temp'), actual)
      if (!relative || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative))) {
        throw new Error('Temporary folder')
      }
    }
    if (!(await fs.stat(actual)).isDirectory()) throw new Error()
    await fs.access(actual, fs.constants.W_OK)
    return actual
  }

  async function read() {
    if (!preference) return defaults
    try {
      const saved = JSON.parse(await fs.readFile(preference, 'utf8'))
      const { mode, folder } = typeof saved === 'string' ? { mode: 'database', folder: saved } : saved
      if (!modes.includes(mode) || (folder !== undefined && !localFolder(folder))) {
        throw new Error('Invalid image settings')
      }
      return settings(mode, folder)
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      return defaults
    }
  }

  async function write(mode, folder) {
    const temporary = preference + '.' + randomUUID() + '.tmp'
    try {
      await fs.writeFile(temporary, JSON.stringify({ mode, folder }), { flag: 'wx' })
      await fs.rename(temporary, preference)
    } finally {
      await fs.rm(temporary, { force: true })
    }
  }

  ipcMain.handle('local-image-folder', async (event, action, choice) => {
    const frame = window.webContents.mainFrame
    if (!frame || event.senderFrame !== frame || !['get', 'choose', 'reset', 'mode'].includes(action) ||
        (action === 'mode' && !modes.includes(choice)) || !preference) {
      return { mode: 'database', folder: '', custom: false, error: 'Invalid image storage request.' }
    }
    let current = defaults
    try {
      current = await read().catch(() => undefined)
      if (!current && action === 'get') {
        return { ...defaults, error: 'Could not read image settings. Choose a storage option again.' }
      }
      current ??= defaults
      if (action === 'get') return current
      const mode = action === 'mode' ? choice : current.mode
      let folder = current.custom && action !== 'reset' ? current.folder : undefined
      if (mode === 'folder' && !await reference.available(safeStorage)) {
        return { ...current, error: 'Windows secure storage is unavailable. Choose another storage option.' }
      }
      if (action === 'reset' && mode === 'folder' && !fallback) {
        return { ...current, error: 'Folder only needs a known location. Choose a folder or another storage option.' }
      }
      if (action === 'choose' || (mode === 'folder' && !folder && !fallback)) {
        const result = await dialog.showOpenDialog(window, {
          title: 'Choose generated images folder', properties: ['openDirectory', 'createDirectory'],
        })
        if (window.isDestroyed() || window.webContents.mainFrame !== frame) throw new Error()
        if (result.canceled) return current
        if (!localFolder(result.filePaths[0])) throw new Error()
        folder = await validate(result.filePaths[0])
      }
      await write(mode, folder)
      return settings(mode, folder)
    } catch {
      return { ...current, error: 'Choose a writable local folder outside ComfyUI\'s temporary directory.' }
    }
  })

  async function prepare() {
    const settings = await read()
    if (settings.mode === 'folder') {
      if (!settings.folder || !await reference.available(safeStorage)) throw new Error('Folder only unavailable')
      await validate(settings.folder)
    }
    return settings
  }

  async function save({ mode, folder }, png, chatId, turnId, signal) {
    const file = path.join(await validate(folder), 'Redstein_' + randomUUID() + '.png')
    const ref = mode === 'folder' ? await reference.seal(safeStorage, chatId, turnId, file, png) : undefined
    signal.throwIfAborted()
    await fs.writeFile(file, png, { flag: 'wx' })
    return ref
  }

  return { prepare, save }
}

module.exports = { registerImageFolder }
