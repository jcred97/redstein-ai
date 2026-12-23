const { randomUUID } = require('node:crypto')
const {
  readLibrary, saveLibrary, inspectModel, displayModel, validName, validCategory,
} = require('../local-models/library.cjs')

function registerLocalModelHandlers({ ipcMain, window, dialog, directory }) {
  const contents = window.webContents
  let pending
  let active

  function cancel() {
    active?.abort()
  }

  contents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) cancel()
  })
  contents.on('render-process-gone', cancel)
  contents.on('destroyed', cancel)

  function trusted(event) {
    return !window.isDestroyed() && event.sender === contents && event.senderFrame &&
      event.senderFrame === contents.mainFrame
  }

  async function display(models) {
    return { models: await Promise.all(models.map(displayModel)) }
  }

  async function choose(relink, signal) {
    const selection = await dialog.showOpenDialog(window, {
      title: relink ? 'Locate the same GGUF model' : 'Add a GGUF model',
      properties: ['openFile', 'dontAddToRecent'],
      filters: [{ name: 'GGUF models', extensions: ['gguf'] }],
    })
    if (selection.canceled || signal.aborted) return { cancelled: true }
    if (selection.filePaths.length !== 1) return { error: 'Choose one GGUF file.' }
    try {
      return await inspectModel(selection.filePaths[0], signal)
    } catch {
      if (signal.aborted) return { cancelled: true }
      return { error: 'Could not read the model. Check the file and try again.' }
    }
  }

  async function change(event, action, args, signal) {
    const models = await readLibrary(directory)
    if (!trusted(event) || signal.aborted) return { cancelled: true }
    const [id, name, category] = args
    const entry = models.find(row => row.id === id)
    if (action !== 'add' && !entry) return { error: 'Model not found. Refresh the library.' }

    if (action === 'remove') {
      models.splice(models.indexOf(entry), 1)
    } else if (action === 'update') {
      if (!validName(name) || !validCategory(category)) return { error: 'Check the model name and category.' }
      entry.name = name.trim()
      entry.category = category
    } else {
      const adding = action === 'add'
      const group = adding ? args[0] : entry.category
      if (!validCategory(group)) return { error: 'Choose Standard or Uncensored.' }
      const selected = await choose(!adding, signal)
      if (selected.cancelled || selected.error) return selected
      if (!adding && selected.sha256 !== entry.sha256) {
        return { error: 'The file does not match this model. Locate the original or add a different model separately.' }
      }
      if (models.some(row => row !== entry && (row.sha256 === selected.sha256 || row.path === selected.path))) {
        return { error: 'This file or model is already registered. Check the existing entry.' }
      }
      if (adding) models.push({ ...selected, id: randomUUID(), category: group })
      else Object.assign(entry, selected, { name: entry.name })
    }

    if (!trusted(event) || signal.aborted) return { cancelled: true }
    await saveLibrary(directory, models, signal)
    return display(models)
  }

  const denied = { error: 'Local model library access denied.' }
  const unavailable = { error: 'Could not access the local model library. Check your Redstein profile.' }
  ipcMain.handle('local-model-list', async event => {
    if (!trusted(event)) return denied
    await pending
    if (!trusted(event)) return denied
    try {
      return await display(await readLibrary(directory))
    } catch {
      return unavailable
    }
  })
  for (const action of ['add', 'update', 'remove', 'relink']) {
    ipcMain.handle('local-model-' + action, (event, ...args) => {
      if (!trusted(event)) return denied
      if (pending) return { error: 'Wait for the current library change to finish.' }
      active = new AbortController()
      pending = change(event, action, args, active.signal)
        .catch(() => active.signal.aborted ? { cancelled: true } : unavailable)
        .finally(() => { active = pending = undefined })
      return pending
    })
  }
}

module.exports = { registerLocalModelHandlers }
