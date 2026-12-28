const { randomUUID } = require('node:crypto')
const {
  readLibrary, saveLibrary, inspectModel, displayModel, validName, validCategory,
} = require('../local-models/library.cjs')
const { createModelRuntime } = require('../local-models/runtime.cjs')

function registerLocalModelHandlers({
  ipcMain, window, dialog, directory, resources, manager,
  runtime = createModelRuntime({ directory, resources }),
}) {
  const contents = window.webContents
  let pending
  let active
  let switching
  let quitting = false

  function cancel() {
    active?.abort()
    if (switching) switching.cancelled = true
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

  async function change(event, action, args, signal) {
    const models = await readLibrary(directory)
    if (!trusted(event) || signal.aborted) return { cancelled: true }
    const [id, name, category] = args
    const adding = action === 'add'
    const entry = adding ? undefined : models.find(row => row.id === id)
    if (!adding && !entry) return { error: 'Model not found. Refresh the library.' }
    const current = runtime.status()
    if (!adding && current.phase !== 'idle' && current.id === id) {
      return { error: 'Unload this model before changing its library entry.' }
    }

    if (action === 'remove') {
      models.splice(models.indexOf(entry), 1)
    } else if (action === 'update') {
      if (!validName(name) || !validCategory(category)) return { error: 'Check the model name and category.' }
      entry.name = name.trim()
      entry.category = category
    } else {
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
  const runtimeDenied = { phase: 'idle', ...denied }
  const wait = () => ({ ...runtime.status(), error: 'Wait for the current library change to finish.' })
  const busy = () => ({ ...runtime.status(), error: 'Wait for the loaded model to finish its current reply.' })
  const changing = () => pending || switching || manager?.isBusy()
  ipcMain.handle('local-chat-manager', (event, action, target, ...extra) => {
    if (!trusted(event) || !manager) return denied
    if (extra.length) throw new Error('Invalid chat model manager request')
    if (action === 'status' && (target === undefined || typeof target === 'boolean')) {
      return target === true ? manager.status(true) : manager.status()
    }
    if (action === 'cancel' && target === undefined) return manager.cancel()
    const model = action === 'install' && (target === 'all' || validCategory(target))
    const projector = (action === 'install-projector' || action === 'verify-projector') && validCategory(target)
    if (!model && !projector) throw new Error('Invalid chat model manager request')
    if (changing() || runtime.status().phase === 'loading') {
      throw new Error('Wait for the current model change to finish.')
    }
    if (action === 'install-projector') return manager.installProjector(target)
    if (action === 'verify-projector') return manager.verifyProjector(target)
    return manager.install(target)
  })
  ipcMain.handle('local-model-runtime-status', event => trusted(event) ? runtime.status() : runtimeDenied)
  ipcMain.handle('local-model-set-idle-minutes', (event, minutes) => {
    if (!trusted(event)) return runtimeDenied
    return runtime.setIdleMinutes(minutes)
  })
  ipcMain.handle('local-model-unload', event => {
    if (!trusted(event)) return runtimeDenied
    if (runtime.status().busy) return busy()
    if (switching) switching.cancelled = true
    return runtime.unload()
  })
  ipcMain.handle('local-model-cancel-load', (event, id) => {
    if (!trusted(event)) return runtimeDenied
    const current = runtime.status()
    if (switching && switching.id === id) switching.cancelled = true
    return current.phase === 'loading' && current.id === id ? runtime.unload() : current
  })
  ipcMain.handle('local-model-load', (event, id, backend) => {
    if (!trusted(event)) return runtimeDenied
    if (changing()) return wait()
    return runtime.load(id, backend)
  })
  ipcMain.handle('local-model-switch', async (event, expectedId, id, backend) => {
    if (!trusted(event)) return runtimeDenied
    if (changing()) return wait()
    if (expectedId === id || !['cpu', 'cuda', 'auto'].includes(backend)) {
      return { ...runtime.status(), error: 'Choose another model and a supported backend.' }
    }
    switching = { id, cancelled: false }
    try {
      const entry = (await readLibrary(directory)).find(model => model.id === id)
      if (!entry || (await displayModel(entry)).status !== 'available') {
        return { ...runtime.status(), error: 'Model unavailable. Refresh the local library.' }
      }
      if (!trusted(event) || switching.cancelled) return runtime.status()
      const current = runtime.status()
      if (current.busy) return busy()
      if (current.phase !== 'ready' || current.id !== expectedId) {
        return { ...current, error: 'The loaded model changed. Check the selection and try again.' }
      }
      const stopped = await runtime.unload()
      if (!trusted(event) || switching.cancelled || stopped.phase !== 'idle' || stopped.error) return stopped
      return await runtime.load(id, backend)
    } catch {
      return { ...runtime.status(), ...unavailable }
    } finally {
      switching = undefined
    }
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
  for (const action of ['add', 'update', 'remove', 'relink']) {
    ipcMain.handle('local-model-' + action, (event, ...args) => {
      if (!trusted(event)) return denied
      if (changing()) return { error: 'Wait for the current library change to finish.' }
      active = new AbortController()
      pending = change(event, action, args, active.signal)
        .catch(() => active.signal.aborted ? { cancelled: true } : unavailable)
        .finally(() => { active = pending = undefined })
      return pending
    })
  }
  return () => {
    quitting = true
    return Promise.all([cancel(), manager?.stop()]).then(([status]) => status)
  }
}

module.exports = { registerLocalModelHandlers }
