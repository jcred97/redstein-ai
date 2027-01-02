const { randomUUID } = require('node:crypto')
const {
  readLibrary, saveLibrary, inspectModel, displayModel, validName, validCategory,
} = require('../local-models/library.cjs')
const { createModelRuntime } = require('../local-models/runtime.cjs')
const { installIds, projectorEntry } = require('../local-models/chat-catalog.cjs')

function registerLocalModelHandlers({
  ipcMain, window, dialog, directory, resources, manager,
  runtime = createModelRuntime({ directory, resources }),
}) {
  const contents = window.webContents
  let pending
  let active
  let loading
  let quitting = false

  function cancel() {
    active?.abort()
    loading?.controller.abort()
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
  const changing = () => pending || loading || manager?.isBusy()
  ipcMain.handle('local-chat-manager', (event, action, target, ...extra) => {
    if (!trusted(event) || !manager) return denied
    if (extra.length) throw new Error('Invalid chat model manager request')
    if (action === 'status' && target === undefined) return manager.status()
    if (action === 'cancel' && target === undefined) return manager.cancel()
    const ids = action === 'install' && installIds(target)
    const projector = action === 'verify-projector' && projectorEntry(target)
    if (!ids && !projector) throw new Error('Invalid chat model manager request')
    if (changing() || runtime.status().phase === 'loading') {
      throw new Error('Wait for the current model change to finish.')
    }
    return projector ? manager.verifyProjector(target) : manager.install(target)
  })
  ipcMain.handle('local-model-runtime-status', event => trusted(event) ? runtime.status() : runtimeDenied)
  ipcMain.handle('local-model-set-idle-minutes', (event, minutes) => {
    if (!trusted(event)) return runtimeDenied
    return runtime.setIdleMinutes(minutes)
  })
  ipcMain.handle('local-model-unload', event => {
    if (!trusted(event)) return runtimeDenied
    if (runtime.status().busy) return busy()
    loading?.controller.abort()
    return runtime.unload()
  })
  ipcMain.handle('local-model-cancel-load', (event, id, requestId) => {
    if (!trusted(event)) return runtimeDenied
    const current = runtime.status()
    if (!loading || loading.id !== id || loading.requestId !== requestId) return current
    loading.controller.abort()
    return current.phase === 'loading' && current.id === id ? runtime.unload() : current
  })

  function validLoad(backend, vision, requestId, extra) {
    const validRequest = requestId === undefined || (typeof requestId === 'string' &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(requestId))
    return validRequest && ['cpu', 'cuda', 'auto'].includes(backend) && (vision === undefined || vision === true) && !extra.length
  }

  function trackLoad(id, requestId, start) {
    const controller = new AbortController()
    const task = start(controller.signal).finally(() => { loading = undefined })
    loading = { id, requestId, controller, task }
    return task
  }

  ipcMain.handle('local-model-load', (event, id, backend, vision, requestId, ...extra) => {
    if (!trusted(event)) return runtimeDenied
    if (changing()) return wait()
    if (!validLoad(backend, vision, requestId, extra)) {
      return { ...runtime.status(), error: 'Choose a supported backend and loading mode.' }
    }
    return trackLoad(id, requestId, () => vision ? runtime.load(id, backend, true) : runtime.load(id, backend))
  })

  function switchError(expectedId, id) {
    const current = runtime.status()
    if (current.busy) return busy()
    if (current.phase !== 'ready' || current.id !== expectedId || (expectedId === id && current.vision)) {
      return { ...current, error: 'The loaded model changed. Check the selection and try again.' }
    }
  }

  ipcMain.handle('local-model-switch', (event, expectedId, id, backend, vision, requestId, ...extra) => {
    if (!trusted(event)) return runtimeDenied
    if (changing()) return wait()
    if ((expectedId === id && !vision) || !validLoad(backend, vision, requestId, extra)) {
      return { ...runtime.status(), error: 'Choose another model or enable vision with a supported backend.' }
    }
    return trackLoad(id, requestId, signal => switchModel(event, { expectedId, id, backend, vision, signal }))
  })

  async function switchModel(event, { expectedId, id, backend, vision, signal }) {
    try {
      const entry = (await readLibrary(directory)).find(model => model.id === id)
      if (!entry || (await displayModel(entry)).status !== 'available') {
        return { ...runtime.status(), error: 'Model unavailable. Refresh the local library.' }
      }
      if (!trusted(event) || signal.aborted) return runtime.status()
      const error = switchError(expectedId, id)
      if (error) return error
      let projector
      if (vision) {
        projector = await runtime.checkVision(entry, signal)
        if (!trusted(event) || signal.aborted) return runtime.status()
        if (projector.error) return { ...runtime.status(), error: projector.error }
        const changed = switchError(expectedId, id)
        if (changed) return changed
      }
      const stopped = await runtime.unload()
      if (!trusted(event) || signal.aborted || stopped.phase !== 'idle' || stopped.error) return stopped
      return await (vision ? runtime.load(id, backend, true, projector) : runtime.load(id, backend))
    } catch {
      return signal.aborted ? runtime.status() : { ...runtime.status(), ...unavailable }
    }
  }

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
    return Promise.all([cancel(), manager?.stop(), loading?.task]).then(([status]) => status)
  }
}

module.exports = { registerLocalModelHandlers }
