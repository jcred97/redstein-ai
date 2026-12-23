const { randomUUID } = require('node:crypto')
const {
  readLibrary, saveLibrary, inspectModel, displayModel, validName, validCategory,
} = require('../local-models/library.cjs')
const { defaultOllamaRoot, discoverOllama, verifyOllama } = require('../local-models/ollama.cjs')
const { copyModel, CopyError } = require('../local-models/copy.cjs')
const { createModelRuntime } = require('../local-models/runtime.cjs')

function registerLocalModelHandlers({
  ipcMain, window, dialog, directory, ollamaRoot, resources,
  runtime = createModelRuntime({ directory, resources }),
}) {
  const contents = window.webContents
  const reviewed = new Map()
  let pending
  let active
  let copyRequest
  let copying = false
  let quitting = false

  function cancel() {
    reviewed.clear()
    active?.abort()
    return runtime.unload()
  }

  contents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) cancel()
  })
  contents.on('render-process-gone', cancel)
  contents.on('destroyed', cancel)

  function trusted(event) {
    return !quitting && !window.isDestroyed() && event.sender === contents && event.senderFrame &&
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

  async function discover(event, models, signal) {
    let found
    try {
      found = await discoverOllama(ollamaRoot ?? defaultOllamaRoot(), signal)
    } catch {
      if (signal.aborted) return { cancelled: true }
      return { error: 'Could not read the Ollama models folder. Check its location and permissions.' }
    }
    if (!trusted(event) || signal.aborted) return { cancelled: true }
    const candidates = []
    for (const candidate of found) {
      if (models.some(row => row.sha256 === candidate.sha256 || row.path === candidate.path)) continue
      const id = randomUUID()
      reviewed.set(id, candidate)
      const { name, size, architecture, quantization, hasChatTemplate } = candidate
      candidates.push({ id, name, size, architecture, quantization, hasChatTemplate })
    }
    return { candidates }
  }

  async function selectOllama(id, signal) {
    const candidate = reviewed.get(id)
    if (!candidate) return { error: 'Discover Ollama models again to select a model.' }
    try {
      return await verifyOllama(candidate, signal)
    } catch {
      if (signal.aborted) return { cancelled: true }
      return { error: 'Could not verify the Ollama model. Discover models again.' }
    }
  }

  async function copy(event, models, entry, requestId, signal) {
    if (typeof requestId !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(requestId)) {
      return { error: 'Invalid copy request.' }
    }
    const model = await displayModel(entry)
    if (model.storage !== 'ollama' || model.status !== 'available') {
      return { error: 'Choose an available Ollama model in the library.' }
    }
    if (signal.aborted || !trusted(event)) return { cancelled: true }
    const selection = await dialog.showOpenDialog(window, {
      title: 'Choose a folder for the Redstein model copy',
      properties: ['openDirectory', 'dontAddToRecent'],
    })
    if (selection.canceled || signal.aborted || !trusted(event)) return { cancelled: true }
    if (selection.filePaths.length !== 1) return { error: 'Choose one local folder.' }
    copying = true
    try {
      await copyModel(entry, selection.filePaths[0], signal, percent => {
        if (!signal.aborted && trusted(event)) contents.send('local-model-copy-progress', { requestId, percent })
      }, async updated => {
        const latest = await readLibrary(directory)
        if (JSON.stringify(latest) !== JSON.stringify(models)) {
          throw new CopyError('The library changed during the copy. Refresh and try again.')
        }
        if (!trusted(event)) active.abort()
        signal.throwIfAborted()
        models[models.indexOf(entry)] = updated
        await saveLibrary(directory, models, signal)
      })
      return display(models)
    } catch (error) {
      if (error instanceof CopyError) return { error: error.message }
      if (signal.aborted) return { cancelled: true }
      return { error: 'Could not complete the copy. Check the folder and your Redstein profile.' }
    } finally {
      copying = false
    }
  }

  async function change(event, action, args, signal) {
    if (action === 'discover-ollama') reviewed.clear()
    const models = await readLibrary(directory)
    if (!trusted(event) || signal.aborted) return { cancelled: true }
    if (action === 'discover-ollama') return discover(event, models, signal)
    const [id, name, category] = args
    const fromOllama = action === 'add-ollama'
    const adding = action === 'add' || fromOllama
    const entry = adding ? undefined : models.find(row => row.id === id)
    if (!adding && !entry) return { error: 'Model not found. Refresh the library.' }
    const current = runtime.status()
    if (!adding && current.phase !== 'idle' && current.id === id) {
      return { error: 'Unload this model before changing its library entry.' }
    }

    if (action === 'copy') return copy(event, models, entry, args[1], signal)
    if (action === 'remove') {
      models.splice(models.indexOf(entry), 1)
    } else if (action === 'update') {
      if (!validName(name) || !validCategory(category)) return { error: 'Check the model name and category.' }
      entry.name = name.trim()
      entry.category = category
    } else {
      const group = fromOllama ? args[1] : adding ? args[0] : entry.category
      if (!validCategory(group)) return { error: 'Choose Standard or Uncensored.' }
      const selected = fromOllama ? await selectOllama(id, signal) : await choose(!adding, signal)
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
    if (fromOllama) reviewed.delete(id)
    return display(models)
  }

  const denied = { error: 'Local model library access denied.' }
  const unavailable = { error: 'Could not access the local model library. Check your Redstein profile.' }
  const runtimeDenied = { phase: 'idle', ...denied }
  ipcMain.handle('local-model-runtime-status', event => trusted(event) ? runtime.status() : runtimeDenied)
  ipcMain.handle('local-model-unload', event => trusted(event) ? runtime.unload() : runtimeDenied)
  ipcMain.handle('local-model-load', (event, id, backend) => {
    if (!trusted(event)) return runtimeDenied
    if (pending) return { ...runtime.status(), error: 'Wait for the current library change to finish.' }
    return runtime.load(id, backend)
  })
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
  ipcMain.handle('local-model-cancel-copy', (event, requestId) => {
    if (!trusted(event)) return denied
    if (copyRequest && copyRequest === requestId) active.abort()
  })
  for (const action of ['copy', 'add', 'update', 'remove', 'relink', 'discover-ollama', 'add-ollama']) {
    ipcMain.handle('local-model-' + action, (event, ...args) => {
      if (!trusted(event)) return denied
      if (pending) return { error: 'Wait for the current library change to finish.' }
      active = new AbortController()
      if (action === 'copy') copyRequest = args[1]
      pending = change(event, action, args, active.signal)
        .catch(() => active.signal.aborted ? { cancelled: true } : unavailable)
        .finally(() => { active = pending = copyRequest = undefined })
      return pending
    })
  }
  return async () => {
    quitting = true
    const stopped = cancel()
    if (copying) await pending
    return stopped
  }
}

module.exports = { registerLocalModelHandlers }
