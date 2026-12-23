const { extname } = require('node:path')
const { readLibrary, displayModel, inspectModel } = require('./library.cjs')
const { LocalServerError } = require('./server.cjs')
const { replyInstructions } = require('../reply-instructions.cjs')
const { defaultOllamaRoot, matchOllamaTag } = require('./ollama.cjs')

function createModelRuntime({
  directory, resources, ollamaRoot,
  checkMemory = require('./memory.cjs').checkMemory,
  watchMemory = require('./memory.cjs').watchMemory,
  verifyBackend = require('./bundle.cjs').verifyBackend,
  startServer = require('./server.cjs').startServer,
}) {
  let state = { phase: 'idle' }
  let active

  function status() {
    return state
  }

  function finish(run, error) {
    run.unwatch?.()
    active = undefined
    state = error ? { ...state, phase: 'idle', error } : { phase: 'idle' }
    return state
  }

  async function preflight(run, size) {
    run.failure = 'Could not check available memory.'
    const { error, gpuId, ...memory } = await checkMemory(size, state.backend)
    run.controller.signal.throwIfAborted()
    state = { ...state, memory }
    if (error) {
      run.failure = error
      throw new Error(error)
    }
    return gpuId
  }

  async function start(run) {
    const { id, backend } = state
    const { signal } = run.controller
    run.failure = 'Model unavailable. Refresh the library or locate the original file.'
    const models = await readLibrary(directory)
    const entry = models.find(model => model.id === id)
    if (!entry || (await displayModel(entry)).status !== 'available') throw new Error(run.failure)
    signal.throwIfAborted()
    await preflight(run, entry.size)

    run.failure = 'Could not verify the bundled llama.cpp engine. Check the Redstein installation.'
    const executable = await verifyBackend(resources, backend, signal)
    signal.throwIfAborted()
    run.failure = 'The model file changed or could not be verified. Locate the original file.'
    const digest = extname(entry.path).toLowerCase() === '.gguf' ? undefined : entry.sha256
    const model = await inspectModel(entry.path, signal, digest)
    if (model.stamp !== entry.stamp || model.size !== entry.size || model.sha256 !== entry.sha256) {
      throw new Error(run.failure)
    }
    const gpuId = await preflight(run, model.size)
    run.failure = 'The model changed during verification. Locate the original file.'
    if ((await displayModel(entry)).status !== 'available') throw new Error(run.failure)
    signal.throwIfAborted()

    run.failure = 'The local engine could not load this model or complete the chat check.'
    run.unwatch = watchMemory(() => {
      if (active === run) void stop('Unloaded the model because available RAM was too low.')
    })
    signal.throwIfAborted()
    run.server = await startServer({ executable, path: model.path, backend, gpuId, signal })
    signal.throwIfAborted()
    run.failure = 'The model file changed while loading. Locate the original file.'
    if ((await displayModel(entry)).status !== 'available') throw new Error(run.failure)
    signal.throwIfAborted()
    run.entry = entry
    state = { ...state, phase: 'ready' }
    run.server.closed.then(() => {
      if (active === run && !signal.aborted) finish(run, 'The local model engine stopped unexpectedly.')
    })
  }

  async function load(id, backend) {
    if (active) return { ...state, error: 'Unload the current model first.' }
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id) || !['cpu', 'cuda'].includes(backend)) {
      return { phase: 'idle', error: 'Choose a library model and a supported backend.' }
    }
    const run = { controller: new AbortController() }
    active = run
    state = { phase: 'loading', id, backend }
    run.starting = start(run)
    try {
      await run.starting
    } catch (error) {
      if (!run.stopping) {
        const message = error instanceof LocalServerError ? error.message : run.failure
        return run.server ? stop(message) : finish(run, message)
      }
    }
    return run.stopping ?? state
  }

  async function loadedEntry(run) {
    const loaded = run.entry
    const entry = (await readLibrary(directory)).find(row => row.id === loaded.id)
    if (!entry || entry.category !== loaded.category || entry.path !== loaded.path ||
        entry.stamp !== loaded.stamp || entry.sha256 !== loaded.sha256 || entry.size !== loaded.size ||
        (await displayModel(entry)).status !== 'available') return
    return entry
  }

  async function matchOllama(tag, category, signal) {
    const run = active
    if (!run || state.phase !== 'ready' || run.entry.category !== category) {
      return { error: 'Load the matching model in the same library category first.' }
    }
    const unavailable = { error: 'Could not verify the current Ollama tag against the loaded model. Check both files and try again.' }
    try {
      const check = AbortSignal.any([signal, run.controller.signal])
      const source = await matchOllamaTag(ollamaRoot ?? defaultOllamaRoot(), tag, run.entry, run.source, check)
      if (!source) return unavailable
      const entry = await loadedEntry(run)
      if (!entry || check.aborted || active !== run || state.phase !== 'ready') return unavailable
      run.source = source
      const stamp = entry.path === source.path ? entry.stamp : entry.stamp + '/' + source.stamp
      return { id: entry.id, name: entry.name, stamp, sha256: entry.sha256, fingerprint: source.fingerprint }
    } catch {
      return unavailable
    }
  }

  async function chat({ connection, model, prompt, history, signal, onDelta, coding }) {
    const run = active
    const unavailable = { error: 'Load the selected model in the local model library before sending.' }
    if (!run || state.phase !== 'ready' || state.id !== model) return unavailable
    const expected = run.entry.category === 'standard' ? 'llama-cpp' : 'llama-cpp-uncensored'
    if (connection !== expected) return { error: 'Choose the matching connection for the loaded model.' }
    if (run.busy) return { error: 'Wait for the loaded model to finish its current reply.' }
    run.busy = true
    try {
      const current = () => active === run && state.phase === 'ready' && !signal.aborted
      const entry = await loadedEntry(run)
      if (!entry) {
        return { error: 'The loaded model changed or is unavailable. Check the library and reload the model.' }
      }
      const instructions = await replyInstructions(coding, { connection, model: entry.name })
      if (!instructions || !current()) return unavailable
      const messages = [
        { role: 'system', content: instructions },
        ...history,
        { role: 'user', content: prompt },
      ]
      const result = await run.server.chat({
        messages, signal, onDelta: text => { if (current()) onDelta(text) },
      })
      return current() ? result : unavailable
    } catch {
      return { error: 'Could not send to the local model. Check the library and try again.' }
    } finally {
      run.busy = false
    }
  }

  async function stop(error) {
    const run = active
    if (!run) return state
    if (run.stopping) return run.stopping
    state = { ...state, phase: 'unloading' }
    run.controller.abort()
    run.stopping = (async () => {
      await run.starting.catch(() => {})
      if (run.server) {
        await run.server.stop()
        await run.server.closed
      }
      return finish(run, error)
    })()
    return run.stopping
  }

  return { status, load, chat, matchOllama, unload: () => stop() }
}

module.exports = { createModelRuntime }
