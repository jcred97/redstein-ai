const { readFile } = require('node:fs/promises')
const { join } = require('node:path')
const { listOllamaModels } = require('./ollama.cjs')
const { replyInstructions } = require('./coding-instructions.cjs')
const { repositoryTools } = require('./repository-tools.cjs')
const { codexContext, validThreadId } = require('./codex-history.cjs')
const { displayChatGPTModel, displayCodexModels, displaySpeeds, isReasoningEffort } = require('../auth/chatgpt-models.cjs')

const receiptFields = new Set(['title', 'merchant', 'amount', 'date', 'time', 'paymentMethod', 'bank'])
const maxImageBytes = 8 * 1024 * 1024
const signInFailures = new Set([
  'invalid', 'cancelled', 'busy', 'error', 'denied', 'timeout', 'storage-error', 'unavailable',
])

function displayAccount(account) {
  if (!account) return null
  const { email, name } = account
  if (email !== null && typeof email !== 'string') return null
  if (name !== null && typeof name !== 'string') return null
  return { email, name, planAccess: account.planAccess === true }
}

function validReceiptImage(image) {
  if (typeof image !== 'string' || image.length > 32 + Math.ceil(maxImageBytes / 3) * 4) return false
  const header = /^data:image\/(png|jpeg|webp);base64,/.exec(image)
  if (!header) return false
  const payload = image.slice(header[0].length)
  return payload.length % 4 === 0 && Buffer.byteLength(payload, 'base64') <= maxImageBytes &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(payload)
}

function registerProviderHandlers({
  ipcMain, window, shell, apiRequest, chatGPTSignIn, detectCodexCli, testCodexConnection, testCodexPlan, listCodexModels, sendCodexTurn,
}) {
  async function providerRequest(options) {
    const result = await apiRequest('providers/openai', options)
    return result.error ? result : { suffix: result.data.key_suffix }
  }

  let pendingChange
  const cachedModels = new Map()
  const pendingModels = new Map()
  let activeScan

  function cancelScan() {
    activeScan?.abort()
    activeScan = undefined
  }

  function cancelWindowOperations() {
    cancelScan()
    chatGPTSignIn.cancel()
  }

  window.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) cancelWindowOperations()
  })
  window.webContents.on('render-process-gone', cancelWindowOperations)
  window.webContents.once('destroyed', cancelWindowOperations)

  ipcMain.handle('open-chatgpt-usage', async event => {
    if (event.senderFrame !== window.webContents.mainFrame) return false
    try {
      await shell.openExternal('https://chatgpt.com/settings/usage')
      return true
    } catch {
      return false
    }
  })

  ipcMain.handle('chatgpt-sign-in-account', async event => {
    if (event.senderFrame !== window.webContents.mainFrame) return null
    try {
      const account = await chatGPTSignIn.account()
      if (account?.status === 'storage-error' || account?.status === 'expired') {
        return { status: account.status }
      }
      return account?.status === undefined ? displayAccount(account) : null
    } catch {
      return { status: 'storage-error' }
    }
  })

  const validKey = key => typeof key === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key)
  const validModel = model => typeof model === 'string' && model.trim() !== ''

  function displayEfforts(efforts) {
    if (!efforts || typeof efforts !== 'object' || Array.isArray(efforts)) return {}
    const entries = Object.entries(efforts).filter(([slug, effort]) => validModel(slug) && isReasoningEffort(effort))
    return entries.length ? { efforts: Object.fromEntries(entries) } : {}
  }

  ipcMain.handle('chatgpt-model-preference-read', async event => {
    const unavailable = { error: 'Could not read ChatGPT model preference.' }
    if (event.senderFrame !== window.webContents.mainFrame) return unavailable
    try {
      const { accountKey, model, efforts } = await chatGPTSignIn.modelPreference()
      if (!validKey(accountKey) || (model !== null && !validModel(model))) return unavailable
      return { accountKey, model, ...displayEfforts(efforts) }
    } catch {
      return unavailable
    }
  })

  ipcMain.handle('chatgpt-model-preference-save', async (event, accountKey, model, effort) => {
    const unavailable = { error: 'Could not save ChatGPT model preference.' }
    if (event.senderFrame !== window.webContents.mainFrame || !validKey(accountKey) || !validModel(model)) return unavailable
    try {
      const change = { accountKey, model }
      if (effort !== undefined) {
        if (!isReasoningEffort(effort)) return unavailable
        change.effort = effort
      }
      await chatGPTSignIn.modelPreference(change)
      return { ok: true }
    } catch {
      return unavailable
    }
  })

  ipcMain.handle('codex-model-preference-read', async event => {
    const unavailable = { error: 'Could not read Codex model preference.' }
    if (event.senderFrame !== window.webContents.mainFrame) return unavailable
    try {
      const { accountKey, model, models, efforts } = await chatGPTSignIn.modelPreference(undefined, 'codex')
      if (!validKey(accountKey) || (model !== null && !validModel(model))) return unavailable
      const rows = displayCodexModels(models)
      return { accountKey, model, ...displayEfforts(efforts), ...(rows && { models: rows }) }
    } catch {
      return unavailable
    }
  })

  ipcMain.handle('codex-model-preference-save', async (event, accountKey, model, effort) => {
    const unavailable = { error: 'Could not save Codex model preference.' }
    if (event.senderFrame !== window.webContents.mainFrame || !validKey(accountKey) || !validModel(model)) return unavailable
    try {
      if (effort !== undefined && !isReasoningEffort(effort)) return unavailable
      await chatGPTSignIn.modelPreference({ accountKey, model, ...(effort && { effort }) }, 'codex')
      return { ok: true }
    } catch {
      return unavailable
    }
  })

  let pendingDetection
  ipcMain.handle('codex-cli-detect', async event => {
    const unavailable = { status: 'unavailable' }
    if (event.senderFrame !== window.webContents.mainFrame) return unavailable
    if (pendingDetection) return pendingDetection
    pendingDetection = Promise.resolve().then(() => detectCodexCli()).then(({ status, version }) => {
      if (status === 'available' && typeof version === 'string') return { status, version }
      return ['missing', 'timeout', 'unreadable'].includes(status) ? { status } : unavailable
    }).catch(() => unavailable).finally(() => {
      pendingDetection = undefined
    })
    return pendingDetection
  })

  async function withCodexApiAccess({ chatId, projectId, model, previousTurnId, effort, speed }, signal, run) {
    if (effort !== undefined || speed !== undefined) {
      const catalog = cachedModels.get('openai-models')
      if (!catalog?.models.includes(model) ||
          (effort !== undefined && !catalog.reasoning_efforts[model].includes(effort)) ||
          (speed !== undefined && !catalog.speed_tiers?.[model]?.includes(speed))) return { status: 'invalid' }
    }
    const endpoint = 'desktop/codex-api/turns'
    const result = await apiRequest(endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chatId, projectId, model, previousTurnId, effort, speed }),
    })
    const token = result.data?.token
    if (result.error || typeof token !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(token)) {
      return { status: 'api-unavailable' }
    }
    let turn
    let release
    try {
      signal.throwIfAborted()
      turn = await run({ connection: 'openai-api', accessToken: token, signal })
    } finally {
      release = await apiRequest(endpoint, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } })
    }
    if (turn.status === 'failed' && !signal.aborted && !release?.error &&
        release?.data?.cancelled === true && release.data.speedRejected === true) {
      return { status: 'speed-unavailable' }
    }
    return turn
  }

  async function requestCodexTurn({ event, requestId, input, signal, onUpdate, codingPrompt }) {
    const { chatId, accountKey, model, prompt, previousTurnId, workspace, projectId, connection = 'chatgpt' } = input ?? {}
    const api = connection === 'openai-api'
    if (api ? workspace !== 'coding' || accountKey !== undefined : connection !== 'chatgpt' || !validKey(accountKey)) {
      return { status: 'invalid' }
    }
    if (!validKey(chatId) || !validModel(model) ||
        (previousTurnId !== undefined && !validKey(previousTurnId)) ||
        typeof prompt !== 'string' || !prompt.trim() || prompt.length > 64000) return { status: 'invalid' }
    const coding = workspace === 'coding'
    const { effort, speed } = input
    if (speed !== undefined && speed !== 'fast' && speed !== 'ultrafast') return { status: 'invalid' }
    if (effort !== undefined && (!coding || !isReasoningEffort(effort))) return { status: 'invalid' }
    if (!coding && (workspace !== undefined || input.contextFiles !== undefined || input.accessId !== undefined)) {
      return { status: 'invalid' }
    }
    if (coding ? !validKey(projectId) : !previousTurnId || projectId !== undefined) {
      return { status: 'project-required' }
    }
    if (coding) onUpdate({ status: 'verifying' })
    const path = `desktop/chats/${chatId}`
    const route = await apiRequest(previousTurnId
      ? path + (coding ? '?workspace=coding' : '')
      : `${path}/route?workspace=coding&project_id=${projectId}`, { signal })
    if (coding && (route.error || route.data?.projectId !== projectId)) return { status: 'project-required' }
    let context
    if (previousTurnId) {
      context = codexContext(route.data, input, requestId)
      if (context.status) return context
    } else if (route.error || route.data?.exists !== false || route.data.localOnly !== false) {
      return { status: 'blocked' }
    }
    let message = prompt
    let allowed
    let executeTool
    let toolScope
    if (input.contextFiles !== undefined || input.accessId !== undefined) {
      if (!signal.aborted && input.contextFiles !== undefined) onUpdate({ status: 'reading' })
      const result = await codingPrompt(event, input, signal)
      if (result.error) return { status: 'context-error', error: result.error }
      allowed = result.allowed
      executeTool = result.executeTool
      if (!api && typeof executeTool === 'function') {
        toolScope = { repositoryTools, allowed, toolDeadline: result.toolDeadline, toolActive: result.toolActive }
      }
      message = result.prompt
      const historyLength = context?.history.reduce((total, item) => total + item.content.length, 0) ?? 0
      if (message.length + historyLength > 64000) return { status: 'context-limit' }
    }
    const identity = (await readFile(join(__dirname, '../../../../shared/redstein-identity.txt'), 'utf8')).trim()
    if (!identity) return { status: 'failed' }
    const instructions = replyInstructions(identity, coding, {
      connection: api ? 'Codex via OpenAI API' : 'Codex via ChatGPT', model,
    })
    signal.throwIfAborted()
    const access = {
      turn: { accountKey, model, ...(effort && { effort }), ...(speed && { speed }) },
      loadModels: plan => listCodexModels({ ...plan, signal: AbortSignal.any([signal, plan.signal]) }),
    }
    async function run(plan, serviceTier = speed) {
      signal.throwIfAborted()
      if (allowed && !await allowed()) {
        return { status: 'context-error', error: 'Repository access changed. Check permissions again.' }
      }
      if (window.isDestroyed() || event.senderFrame !== window.webContents.mainFrame) return { status: 'failed' }
      const combined = AbortSignal.any([signal, plan.signal])
      if (coding && !combined.aborted) onUpdate({ status: 'requesting' })
      return sendCodexTurn({ ...plan, signal: combined }, {
        model, prompt: message, instructions, ...context,
        ...(coding && { verbosity: 'low' }),
        ...(executeTool && { executeTool }),
        ...toolScope,
        ...(effort && { effort }), ...(serviceTier && { speed: serviceTier }),
        onDelta: delta => {
          if (!combined.aborted && typeof delta === 'string' && delta) onUpdate({ delta })
        },
        ...(coding && { onFinishing: () => {
          if (!combined.aborted) onUpdate({ status: 'finishing' })
        } }),
      })
    }
    const result = api ? await withCodexApiAccess(input, signal, run) : await chatGPTSignIn.withCodexAccess(run, access)
    if (result.status !== 'success') return result
    if (!validThreadId(result.threadId) || result.threadId === context?.threadId ||
        typeof result.text !== 'string' || !result.text.trim()) return { status: 'invalid' }
    return {
      status: 'success', text: result.text, threadId: result.threadId, previousThreadId: context?.threadId,
      outputTokens: result.outputTokens,
    }
  }

  let activeCodex
  async function runCodex(event, operation, input) {
    if (event.senderFrame !== window.webContents.mainFrame) return { status: 'failed' }
    if (activeCodex) return { status: 'busy' }
    const controller = new AbortController()
    const { promise, resolve } = Promise.withResolvers()
    const api = operation === 'turn' && input?.input?.connection === 'openai-api'
    activeCodex = { operation, api, controller, done: promise }
    try {
      if (api && pendingChange) return { status: 'api-unavailable' }
      let result
      if (operation === 'local') result = await testCodexConnection()
      else if (operation === 'plan') result = await chatGPTSignIn.withCodexAccess(testCodexPlan)
      else if (operation === 'turn') result = await requestCodexTurn({
        ...input, signal: AbortSignal.any([input.signal, controller.signal]),
      })
      else result = await chatGPTSignIn.withCodexAccess(listCodexModels, { includeModels: true, refresh: input === true })
      if (controller.signal.aborted) return { status: 'unauthorized' }
      const { status, models } = result
      if (operation === 'turn') {
        if (status === 'context-error') return result
        if (api && status === 'speed-unavailable') return { status }
        if (['blocked', 'project-required', 'context-limit', 'conflict', 'interrupted', 'api-unavailable'].includes(status)) return { status }
        if (status === 'success') return result
      }
      if (operation === 'catalog' && status === 'success') {
        const rows = displayCodexModels(models)
        return rows ? { status, models: rows } : { status: 'invalid' }
      }
      if (operation !== 'local' && (status === 'unauthorized' || status === 'unverified')) return { status }
      return ['success', 'missing', 'timeout', 'invalid', 'busy'].includes(status) ? { status } : { status: 'failed' }
    } catch {
      return { status: controller.signal.aborted ? 'unauthorized' : 'failed' }
    } finally {
      activeCodex = undefined
      resolve()
    }
  }
  ipcMain.handle('codex-connection-test', event => runCodex(event, 'local'))
  ipcMain.handle('codex-plan-test', event => runCodex(event, 'plan'))
  let pendingCatalog
  function codexModelsChanged(result) {
    if (!window.isDestroyed()) window.webContents.send('codex-models-changed', result)
  }

  chatGPTSignIn.onCodexCatalogExpired?.(async () => {
    await activeCodex?.done
    codexModelsChanged()
  })

  ipcMain.handle('codex-models', (event, refresh) => {
    if (event.senderFrame !== window.webContents.mainFrame) return { status: 'failed' }
    if (pendingCatalog) return pendingCatalog
    pendingCatalog = runCodex(event, 'catalog', refresh).finally(() => { pendingCatalog = undefined })
    if (refresh === true) pendingCatalog.then(codexModelsChanged)
    return pendingCatalog
  })

  ipcMain.handle('ollama-models', event => {
    if (event.senderFrame !== window.webContents.mainFrame) return { error: 'Invalid model request.' }
    return listOllamaModels()
  })

  ipcMain.handle('chatgpt-models', async (event, refresh) => {
    if (event.senderFrame !== window.webContents.mainFrame) return { error: 'Invalid model request.' }
    const unavailable = { error: 'Could not load ChatGPT models. Try again.' }
    try {
      const { models } = await chatGPTSignIn.listModels(refresh === true)
      if (!Array.isArray(models)) return unavailable
      return { models: models.map(displayChatGPTModel) }
    } catch {
      return unavailable
    }
  })

  ipcMain.handle('chatgpt-sign-in-start', async event => {
    if (event.senderFrame !== window.webContents.mainFrame) return { status: 'error' }
    try {
      const result = await chatGPTSignIn.start()
      if (signInFailures.has(result.status)) return { status: result.status }
      if (result.status !== 'signed-in') return { status: 'error' }
      const account = displayAccount(result.account)
      codexModelsChanged()
      return account ? { status: 'signed-in', account } : { status: 'invalid' }
    } catch {
      return { status: 'error' }
    }
  })

  ipcMain.handle('chatgpt-sign-in-cancel', event => {
    if (event.senderFrame === window.webContents.mainFrame) chatGPTSignIn.cancel()
  })

  ipcMain.handle('chatgpt-sign-in-disconnect', async event => {
    if (event.senderFrame !== window.webContents.mainFrame) return { status: 'error' }
    try {
      const pending = activeCodex?.operation === 'local' || activeCodex?.api ? undefined : activeCodex
      pending?.controller.abort()
      const [{ status }] = await Promise.all([chatGPTSignIn.disconnect(), pending?.done])
      codexModelsChanged()
      return { status: status === 'disconnected' || status === 'storage-error' ? status : 'error' }
    } catch {
      return { status: 'error' }
    }
  })

  async function changeProvider(options) {
    if (pendingChange) return { error: 'A provider change is already in progress.' }
    cancelScan()
    const pending = activeCodex?.api ? activeCodex : undefined
    pending?.controller.abort()
    pendingChange = pending ? pending.done.then(() => providerRequest(options)) : providerRequest(options)
    try {
      const result = await pendingChange
      if (!result.error) {
        cachedModels.clear()
        pendingModels.clear()
        if (!window.isDestroyed()) window.webContents.send('openai-models-changed')
      }
      return result
    } finally {
      pendingChange = undefined
    }
  }

  ipcMain.handle('openai-status', async event => {
    if (event.senderFrame !== window.webContents.mainFrame) return { error: 'Invalid Settings request.' }
    if (pendingChange) await pendingChange
    return providerRequest()
  })

  async function fetchReceiptModels() {
    const result = await apiRequest('providers/openai/receipt-models')
    if (result.error) return result
    const models = result.data?.models
    if (!Array.isArray(models) || !models.every(id => typeof id === 'string' && id.trim())) {
      return { error: 'Could not read the available receipt models. Try again.' }
    }
    return { models }
  }

  ipcMain.handle('openai-receipt-cancel', event => {
    if (event.senderFrame === window.webContents.mainFrame) cancelScan()
  })

  ipcMain.handle('openai-receipt-scan', async (event, model, image) => {
    if (event.senderFrame !== window.webContents.mainFrame) return { error: 'Invalid receipt request.' }
    if (pendingChange) return { error: 'Wait for the OpenAI settings change to finish before scanning.' }
    if (activeScan) return { error: 'A receipt scan is already in progress.' }
    if (typeof model !== 'string' || !model.trim()) return { error: 'Select a receipt model.' }
    if (!validReceiptImage(image)) return { error: 'Choose a PNG, JPEG or WebP image up to 8 MB.' }
    const controller = new AbortController()
    activeScan = controller
    try {
      const result = await apiRequest('providers/openai/receipt-scan', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ model, image }), signal: controller.signal
      }, 90000)
      if (controller.signal.aborted) return { error: 'Receipt scan canceled.' }
      if (result.error) return result
      const suggestions = result.data?.suggestions
      if (!suggestions || typeof suggestions !== 'object' || Array.isArray(suggestions) ||
          !Object.entries(suggestions).every(([field, value]) => receiptFields.has(field) && typeof value === 'string')) {
        return { error: 'Could not read the receipt suggestions. Try again.' }
      }
      return { suggestions }
    } finally {
      if (activeScan === controller) activeScan = undefined
    }
  })

  async function fetchModels() {
    const result = await apiRequest('providers/openai/models')
    if (result.error) return result
    const { models, reasoning_efforts } = result.data ?? {}
    if (!Array.isArray(models) || !models.every(id => typeof id === 'string' && id.trim()
        && Array.isArray(reasoning_efforts?.[id]) && reasoning_efforts[id].every(level => typeof level === 'string'))) {
      return { error: 'Could not read the available models. Try again.' }
    }
    const tiers = result.data.speed_tiers
    if (!tiers) return { models, reasoning_efforts }
    const speed_tiers = Object.fromEntries(models.map(id => [id, displaySpeeds(tiers[id]).speeds ?? []]))
    return { models, reasoning_efforts, speed_tiers }
  }

  function registerModelList(channel, fetchList) {
    ipcMain.handle(channel, async (event, refresh) => {
      if (event.senderFrame !== window.webContents.mainFrame) return { error: 'Invalid model request.' }
      if (pendingChange) await pendingChange
      if (pendingModels.has(channel)) return pendingModels.get(channel)
      if (cachedModels.has(channel) && refresh !== true) return cachedModels.get(channel)
      cachedModels.delete(channel)
      const request = fetchList().then(result => {
        if (pendingModels.get(channel) !== request) return { error: 'OpenAI settings changed. Reload the model list.' }
        if (!result.error) cachedModels.set(channel, result)
        return result
      }).finally(() => {
        if (pendingModels.get(channel) === request) pendingModels.delete(channel)
      })
      pendingModels.set(channel, request)
      return request
    })
  }

  registerModelList('openai-models', fetchModels)
  registerModelList('openai-receipt-models', fetchReceiptModels)

  ipcMain.handle('openai-test-save', async (event, key) => {
    if (event.senderFrame !== window.webContents.mainFrame || typeof key !== 'string') {
      return { error: 'Invalid Settings request.' }
    }
    return changeProvider({
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: key })
    })
  })

  ipcMain.handle('openai-disconnect', event => {
    if (event.senderFrame !== window.webContents.mainFrame) {
      return { error: 'Invalid Settings request.' }
    }
    return changeProvider({ method: 'DELETE' })
  })

  return (event, requestId, input, signal, onUpdate, codingPrompt) =>
    runCodex(event, 'turn', { event, requestId, input, signal, onUpdate, codingPrompt })
}

module.exports = { registerProviderHandlers }
