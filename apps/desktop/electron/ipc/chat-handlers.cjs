const { isDeepStrictEqual } = require('node:util')
const { isLegacyConnection, validLegacyTurn, inheritedCount } = require('./legacy-history.cjs')
const { decodeLocalFiles, previewLocalSheet } = require('./local-attachments.cjs')
const { validChatGPTImages, encodeChatGPTImages } = require('./chatgpt-images.cjs')
const { isReasoningEffort } = require('../auth/chatgpt-models.cjs')
const { registerRepositoryHandlers, validLogo } = require('./repository-handlers.cjs')
const { createTurnCoordinator } = require('../agent-harness/turn-coordinator.cjs')
const imageReference = require('../local-models/image-reference.cjs')
const { interpretImagePrompt } = require('../local-models/image-prompt.cjs')

const CONTEXT_CHARACTERS = 64_000
const MESSAGE_OVERHEAD = 16

function countCodePoints(text, limit) {
  let count = 0
  for (const point of text) {
    count++
    if (count > limit) break
  }
  return count
}

function chatGPTContextError(prompt, history = []) {
  const promptLimit = CONTEXT_CHARACTERS - MESSAGE_OVERHEAD
  let remaining = promptLimit
  for (const { content } of history) {
    remaining -= MESSAGE_OVERHEAD
    remaining -= countCodePoints(content, remaining)
    if (remaining < 1) return 'This conversation is too long to continue. Start a new chat to keep going.'
  }

  const length = countCodePoints(prompt, promptLimit)
  if (length > promptLimit) return `Shorten your message to ${promptLimit.toLocaleString('en-US')} characters or fewer.`
  if (length > remaining) return 'This message and the conversation are too long. Shorten your message or start a new chat.'
}

function completedReply(reply, { outputTokens, reportedSpeed }) {
  return {
    reply,
    ...(Number.isSafeInteger(outputTokens) && outputTokens >= 0 && { outputTokens }),
    ...(['standard', 'fast', 'ultrafast'].includes(reportedSpeed) && { reportedSpeed }),
  }
}

function chatGPTFailure(reason) {
  switch (reason) {
    case 'image-unavailable': return { error: 'ChatGPT could not accept this image request. Try a smaller image or a ChatGPT model that accepts images.' }
    case 'model-unavailable': return { reason, error: 'This ChatGPT model is currently unavailable.' }
    case 'catalog-unavailable': return { reason, error: 'Could not load ChatGPT models.' }
    case 'effort-unavailable': return { reason, error: 'This intelligence level is unavailable. Refresh models to check the available levels.' }
    case 'speed-unavailable': return { reason, error: 'This speed is unavailable. Refresh models to check the available speeds.' }
    case 'usage-limit': return { reason, error: 'You’ve reached a ChatGPT usage limit. Try again later.' }
    case 'usage-unavailable': return { error: 'ChatGPT could not check your usage. Try again later.' }
    case 'rate-limit': return { error: 'ChatGPT is busy. Try again shortly.' }
    case 'service-unavailable': return { error: 'ChatGPT is temporarily unavailable. Try again later.' }
    case 'plan-ineligible': return { error: 'ChatGPT plan usage is unavailable for this account or workspace.' }
    case 'unauthorized': return { error: 'Check your ChatGPT sign-in and plan access in AI connections.' }
    case 'timeout': return { error: 'ChatGPT timed out. Try again.' }
    case 'unavailable': return { error: 'Check your ChatGPT connection and try again.' }
    case 'context-limit': return { error: 'This model cannot fit the full conversation. Shorten your message or start a new chat.' }
    default: return { error: 'ChatGPT did not finish the reply. Try again.' }
  }
}

function attachmentPayload(files) {
  if (files === undefined) return undefined
  if (!Array.isArray(files) || files.length > 4) return null
  const attachments = []
  let bytes = 0
  for (const file of files) {
    const { name, mime, data } = file ?? {}
    if (typeof name !== 'string' || !name.trim() || /[\\/]/.test(name) || Array.from(name).length > 255 ||
        typeof mime !== 'string' || !mime || mime.length > 100 || typeof data !== 'string' || !data) return null
    bytes += Buffer.byteLength(data, 'base64')
    if (bytes > 10 * 1024 * 1024) return null
    attachments.push({ name, mime, data })
  }
  return attachments
}

function isLlamaConnection(connection) {
  return connection === 'llama-cpp' || connection === 'llama-cpp-uncensored'
}

function registerChatHandlers({
  directory, safeStorage, nativeImage, discardPreview, comfyRoot,
  ipcMain, window, dialog, shell, apiRequest, chatGPTSignIn, runCodexTurn, apiChatSignal, supportsRepositoryTools, runtime, comfyReady,
}) {
  const images = require('../local-models/image-generation.cjs')
  const imageFolder = require('../local-models/image-folder.cjs').registerImageFolder({
    ipcMain, window, dialog, directory, safeStorage, root: comfyRoot,
  })
  const completedImages = new Map()
  const completedText = new Map()
  const completedLlama = new Map()
  const completedCodex = new Map()
  const completedReplies = [completedText, completedImages, completedLlama, completedCodex]
  ipcMain.handle('open-chat-source', async (event, href) => {
    if (event.senderFrame !== window.webContents.mainFrame || typeof href !== 'string') return false
    try {
      const url = new URL(href)
      if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return false
      await shell.openExternal(url.href)
      return true
    } catch {
      return false
    }
  })
  const isChatId = value => typeof value === 'string'
    && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
  async function desktopRequest(route, options, timeout) {
    const result = await apiRequest(`desktop/${route}`, options, timeout)
    return result.error ? result : result.data
  }
  function historyRequest(route, options, timeout) {
    return desktopRequest(`chats${route}`, options, timeout)
  }
  async function codingPrompt(event, input, signal) {
    const trusted = () => !signal.aborted && !window.isDestroyed() && event.senderFrame === window.webContents.mainFrame
    if (!trusted() || input.workspace !== 'coding' || !isChatId(input.projectId)) {
      return { error: 'Could not verify the Coding project.' }
    }
    const result = await repository.context(input, trusted)
    if (!trusted()) return { error: 'File review was interrupted.' }
    if (result.error) return result
    return {
      prompt: input.prompt.trim() + '\n\n' + result.context, allowed: result.allowed, executeTool: result.executeTool,
      toolDeadline: result.toolDeadline, toolActive: result.toolActive,
    }
  }
  function writeProject(route, method, name, logo) {
    const trimmed = typeof name === 'string' ? name.trim() : ''
    if (!trimmed || Array.from(trimmed).length > 80) return { error: 'Enter a project name of 1 to 80 characters.' }
    return desktopRequest(route, {
      method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: trimmed, logo })
    })
  }
  function workspaceRoute(event, workspace = 'chat', path) {
    if (event.senderFrame !== window.webContents.mainFrame) return null
    if (workspace === 'chat') return path
    if (workspace === 'coding') return `${path}?workspace=coding`
    return null
  }
  const repository = registerRepositoryHandlers({
    ipcMain, window, dialog, desktopRequest, isChatId, chatGPTSignIn, supportsRepositoryTools,
  })
  ipcMain.handle('desktop-projects-list', (event, workspace) => {
    const route = workspaceRoute(event, workspace, 'projects')
    if (!route) return { error: 'Invalid project request.' }
    return desktopRequest(route)
  })
  ipcMain.handle('desktop-project-create', (event, name, workspace, logo) => {
    const route = workspaceRoute(event, workspace, 'projects')
    if (!route) return { error: 'Invalid project request.' }
    if (logo !== undefined && (workspace !== 'coding' || !validLogo(logo))) return { error: 'Choose a valid project logo.' }
    return writeProject(route, 'POST', name, logo)
  })
  ipcMain.handle('desktop-project-rename', (event, id, name, workspace) => {
    if (!isChatId(id)) return { error: 'Invalid project.' }
    const route = workspaceRoute(event, workspace, `projects/${id}`)
    if (!route) return { error: 'Invalid project.' }
    return writeProject(route, 'PATCH', name)
  })
  ipcMain.handle('desktop-project-delete', (event, id) => {
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(id)) return { error: 'Invalid project.' }
    return desktopRequest(`projects/${id}`, { method: 'DELETE' })
  })
  function handleProjectContext(channel, handle) {
    ipcMain.handle(channel, (event, id, value) => {
      if (event.senderFrame !== window.webContents.mainFrame || !isChatId(id)) return { error: 'Invalid project.' }
      return handle(`projects/${id}/context`, value)
    })
  }
  handleProjectContext('desktop-project-context', route => desktopRequest(route))
  handleProjectContext('desktop-project-instructions', (route, instructions) => {
    if (typeof instructions !== 'string' || Array.from(instructions.trim()).length > 4000) {
      return { error: 'Enter up to 4,000 characters of project instructions.' }
    }
    return desktopRequest(route, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ instructions: instructions.trim() })
    })
  })
  handleProjectContext('desktop-project-files-add', (route, files) => {
    const attachments = attachmentPayload(files)
    if (!attachments?.length) return { error: 'Invalid or oversized project files.' }
    return desktopRequest(`${route}/files`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ attachments })
    })
  })
  handleProjectContext('desktop-project-file', (route, fileId) => {
    if (!isChatId(fileId)) return { error: 'Invalid project file.' }
    return desktopRequest(`${route}/files/${fileId}`)
  })
  handleProjectContext('desktop-project-file-remove', (route, fileId) => {
    if (!isChatId(fileId)) return { error: 'Invalid project file.' }
    return desktopRequest(`${route}/files/${fileId}`, { method: 'DELETE' })
  })
  function handleDocuments(channel, handle) {
    ipcMain.handle('desktop-canvas-' + channel, (event, ...args) => {
      if (event.senderFrame !== window.webContents.mainFrame) return { error: 'Invalid document request.' }
      return handle('canvas/documents', ...args)
    })
    ipcMain.handle('desktop-' + channel, (event, projectId, ...args) => {
      if (event.senderFrame !== window.webContents.mainFrame || !isChatId(projectId)) return { error: 'Invalid project.' }
      return handle(`projects/${projectId}/documents`, ...args)
    })
  }
  function writeDocument(route, method, title, content, version) {
    const trimmed = typeof title === 'string' ? title.trim() : ''
    if (!trimmed || Array.from(trimmed).length > 100) return { error: 'Enter a title of 1 to 100 characters.' }
    if (typeof content !== 'string' || Array.from(content).length > 200000) {
      return { error: 'Enter up to 200,000 characters of document text.' }
    }
    return desktopRequest(route, {
      method, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: trimmed, content, version })
    })
  }
  const validVersion = version => Number.isSafeInteger(version) && version > 0
  handleDocuments('documents-list', route => desktopRequest(route))
  handleDocuments('document-create', (route, title, content) => writeDocument(route, 'POST', title, content))
  handleDocuments('document-load', (route, id) => {
    if (!isChatId(id)) return { error: 'Invalid document.' }
    return desktopRequest(`${route}/${id}`)
  })
  handleDocuments('document-save', (route, id, title, content, version) => {
    if (!isChatId(id) || !validVersion(version)) return { error: 'Invalid document or version.' }
    return writeDocument(`${route}/${id}`, 'PATCH', title, content, version)
  })
  handleDocuments('document-delete', (route, id, version) => {
    if (!isChatId(id) || !validVersion(version)) return { error: 'Invalid document or version.' }
    return desktopRequest(`${route}/${id}?version=${version}`, { method: 'DELETE' })
  })
  ipcMain.handle('desktop-chats-list', (event, workspace) => {
    const route = workspaceRoute(event, workspace, 'chats')
    if (!route) return { error: 'Invalid history request.' }
    return desktopRequest(route)
  })
  ipcMain.handle('desktop-chat-load', async (event, chatId, workspace) => {
    if (!isChatId(chatId)) return { error: 'Invalid chat.' }
    const route = workspaceRoute(event, workspace, `chats/${chatId}`)
    if (!route) return { error: 'Invalid chat.' }
    const result = await desktopRequest(route)
    if (!result?.codexThreadId) return result
    const { codexThreadId, ...chat } = result
    return chat
  })
  ipcMain.handle('local-image-checkpoints', async event => {
    if (event.senderFrame !== window.webContents.mainFrame) return { error: 'Invalid image request.' }
    try {
      await comfyReady
      return { checkpoints: await images.listCheckpoints() }
    } catch {
      return { error: 'Could not reach ComfyUI on 127.0.0.1:8188. Check your local installation and try again.' }
    }
  })
  function valid1024Image(image) {
    if (typeof image !== 'string' || image.length > 8 * 1024 * 1024 ||
        !image.startsWith('iVBORw0KGgo') || image.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image)) return false
    const header = Buffer.from(image.slice(0, 32), 'base64')
    return header.length === 24 && header.readUInt32BE(16) === 1024 && header.readUInt32BE(20) === 1024
  }
  ipcMain.handle('local-reply-image', async (event, chatId, turnId) => {
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(chatId) || !isChatId(turnId)) {
      return { error: 'Invalid image request.' }
    }
    const result = await historyRequest(`/${chatId}/turns/${turnId}/image`)
    if (result?.imageRef !== undefined) {
      const image = await imageReference.load(safeStorage, chatId, turnId, result.imageRef).catch(() => undefined)
      return image ? { image } : { error: 'Restore the original PNG in its saved folder and reopen the chat.' }
    }
    const image = result?.image
    if (typeof image !== 'string' || !image.startsWith('iVBORw0KGgo') || (Buffer.byteLength(image, 'base64') > 2097152 && !valid1024Image(image))) {
      return { error: 'Could not read the saved image.' }
    }
    return { image }
  })
  ipcMain.handle('desktop-chat-image', async (event, chatId, turnId, position) => {
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(chatId) || !isChatId(turnId)
        || !Number.isInteger(position) || position < 0 || position >= 4) {
      return { error: 'Invalid chat image request.' }
    }
    const result = await historyRequest(`/${chatId}/turns/${turnId}/images/${position}`)
    if (result?.error) return { error: result.error }
    const { mime, data } = result ?? {}
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(mime) || typeof data !== 'string'
        || !data || Buffer.byteLength(data, 'base64') > 10 * 1024 * 1024 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)
        || data.length % 4 !== 0) {
      return { error: 'Invalid chat image.' }
    }
    return { mime, data }
  })
  ipcMain.handle('desktop-chat-update', (event, chatId, changes, workspace) => {
    if (!isChatId(chatId)) return { error: 'Invalid chat update.' }
    const route = workspaceRoute(event, workspace, `chats/${chatId}`)
    if (!route || !changes || typeof changes !== 'object' || Array.isArray(changes) || !Object.keys(changes).length) {
      return { error: 'Invalid chat update.' }
    }
    const patch = {}
    for (const [key, value] of Object.entries(changes)) {
      if (key === 'title') {
        const title = typeof value === 'string' ? value.trim() : ''
        if (!title || Array.from(title).length > 100) return { error: 'Enter a title of 1 to 100 characters.' }
        patch.title = title
      } else if (key === 'projectId' && (value === null || isChatId(value))) {
        patch.projectId = value
      } else if ((key === 'pinned' || key === 'archived') && typeof value === 'boolean') {
        patch[key] = value
      } else {
        return { error: 'Invalid chat update.' }
      }
    }
    const update = () => desktopRequest(route, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch)
    })
    return workspace === 'coding' && Object.hasOwn(patch, 'projectId')
      ? changeCodingChat(chatId, update) : update()
  })
  ipcMain.handle('desktop-chat-delete', async (event, chatId, workspace) => {
    if (!isChatId(chatId)) return { error: 'Invalid chat.' }
    const route = workspaceRoute(event, workspace, `chats/${chatId}`)
    if (!route) return { error: 'Invalid chat.' }
    const remove = () => desktopRequest(route, { method: 'DELETE' })
    if (workspace === 'coding') return changeCodingChat(chatId, remove)
    const result = await remove()
    if (!result?.error) {
      for (const replies of completedReplies) replies.delete(chatId)
    }
    return result
  })
  ipcMain.handle('desktop-chat-title', (event, chatId, turnId) => {
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(chatId) || !isChatId(turnId)) {
      return { error: 'Invalid chat or turn.' }
    }
    return historyRequest(`/${chatId}/title`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ turn_id: turnId })
    }, 90000)
  })
  ipcMain.handle('desktop-chat-branch', (event, chatId, turnId, question, model, files) => {
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(chatId) || !isChatId(turnId)
        || typeof question !== 'string' || !question.trim() || typeof model !== 'string' || !model.trim()) {
      return { error: 'Invalid chat message.' }
    }
    const attachments = attachmentPayload(files)
    if (attachments === null) return { error: 'Invalid or oversized attachments.' }
    return historyRequest(`/${chatId}/turns/${turnId}/branch`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: question.trim(), model, attachments })
    })
  })
  ipcMain.handle('desktop-chat-bind-chatgpt', async (event, chatId, accountKey, previousTurnId) => {
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(chatId)
        || !isChatId(accountKey) || !isChatId(previousTurnId)) return { error: 'Invalid chat request.' }
    try {
      const preference = await chatGPTSignIn.modelPreference()
      if (preference.accountKey !== accountKey) return { error: 'Check your ChatGPT account.' }
      const result = await historyRequest(`/${chatId}/bind-chatgpt`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountKey, previousTurnId })
      })
      if (result.accountKey === accountKey) return { accountKey }
    } catch {
      return { error: 'Check your ChatGPT sign-in and plan access.' }
    }
    return { error: 'Could not link this chat. Reopen it and try again.' }
  })
  async function matchesAccount(accountKey) {
    try {
      return isChatId(accountKey) && (await chatGPTSignIn.modelPreference()).accountKey === accountKey
    } catch {
      return false
    }
  }
  ipcMain.handle('desktop-turn-save', async (event, chatId, turnId, question, reply, model, files, projectId, options) => {
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(chatId) || !isChatId(turnId)
        || (projectId !== undefined && !isChatId(projectId))
        || typeof question !== 'string' || typeof reply !== 'string'
        || (model !== undefined && (typeof model !== 'string' || !model.trim()))) {
      return { error: 'Invalid chat message.' }
    }
    const attachments = attachmentPayload(files)
    if (attachments === null) return { error: 'Invalid or oversized attachments.' }
    const body = { question, reply, model, attachments, projectId }
    const image = completedImages.get(chatId)
    if (image || options?.replyImage === true) {
      if (!image || image.turnId !== turnId || image.question !== question || image.reply !== reply ||
          image.model !== model || image.previousTurnId !== options?.previousTurnId || projectId !== undefined ||
          options?.connection !== 'openai-api' || options.replyImage !== true || options.accountKey !== undefined ||
          options.workspace !== undefined || options.mode !== undefined || options.effort !== undefined || attachments?.length) {
        return { error: 'Could not verify the completed OpenAI image.' }
      }
      const result = await historyRequest(`/${chatId}/turns/${turnId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, reply, model, previousTurnId: image.previousTurnId,
          provider: 'openai', connection: 'openai-api', mode: 'chat', replyImage: image.png }),
      })
      if (result && !result.error && completedImages.get(chatId) === image) completedImages.delete(chatId)
      return result
    }
    const llama = completedLlama.get(chatId)
    if (isLlamaConnection(options?.connection) || llama?.turnId === turnId) {
      const coding = options?.workspace === 'coding'
      if (!llama || llama.turnId !== turnId || llama.connection !== options?.connection ||
          llama.model !== model || llama.question !== question || llama.reply !== reply ||
          llama.previousTurnId !== options.previousTurnId || llama.workspace !== options.workspace ||
          (coding && llama.projectId !== projectId) || options.accountKey !== undefined || options.effort !== undefined ||
          (options.mode !== undefined && options.mode !== 'chat') || attachments?.length) {
        return { error: 'Could not verify this completed llama.cpp reply.' }
      }
      const scope = coding ? '?workspace=coding' : ''
      const result = await historyRequest(`/${chatId}/turns/${turnId}/llama-cpp${scope}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question, reply, model, projectId, connection: llama.connection, previousTurnId: llama.previousTurnId,
          replyImage: llama.replyImage, replyImageRef: llama.replyImageRef }),
      })
      if (result && !result.error && completedLlama.get(chatId) === llama) completedLlama.delete(chatId)
      return result
    }
    const completed = completedCodex.get(chatId)
    if (options?.workspace !== undefined || options?.mode === 'codex' || completed?.turnId === turnId) {
      if (!completed || completed.turnId !== turnId || completed.question !== question ||
          completed.workspace !== options?.workspace || completed.projectId !== projectId ||
          completed.reply !== reply || completed.model !== model || completed.accountKey !== options?.accountKey ||
          completed.previousTurnId !== options?.previousTurnId || options?.connection !== completed.connection ||
          options.mode !== 'codex' || attachments?.length || options.effort !== completed.effort) {
        return { error: 'Could not verify this completed Codex reply.' }
      }
      const scope = completed.workspace === 'coding' ? '?workspace=coding' : ''
      const endpoint = completed.connection === 'openai-api' ? 'codex-api' : 'chatgpt'
      const result = await historyRequest(`/${chatId}/turns/${turnId}/${endpoint}${scope}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...body, provider: 'openai', connection: completed.connection, mode: 'codex',
          accountKey: completed.accountKey, previousTurnId: completed.previousTurnId, effort: completed.effort,
          codexThreadId: completed.threadId, previousCodexThreadId: completed.previousThreadId,
        })
      })
      if (result && !result.error && completedCodex.get(chatId) === completed) completedCodex.delete(chatId)
      return result
    }
    if (options !== undefined) {
      const { connection, effort } = options ?? {}
      if (!['openai-api', 'chatgpt'].includes(connection) || (effort !== undefined && !isReasoningEffort(effort))) {
        return { error: 'Invalid chat settings.' }
      }
      if (connection === 'chatgpt') {
        const { accountKey, previousTurnId } = options
        if (!isChatId(accountKey) || (previousTurnId !== undefined && !isChatId(previousTurnId))) {
          return { error: 'Invalid ChatGPT conversation.' }
        }
        if (!model || !question.trim() || !reply.trim() || files !== undefined) {
          return { error: 'Only completed ChatGPT replies can be saved.' }
        }
        Object.assign(body, { accountKey, previousTurnId })
      } else {
        const { accountKey, previousTurnId } = options
        if (previousTurnId !== undefined && !isChatId(previousTurnId)) return { error: 'Invalid previous turn.' }
        if (accountKey !== undefined && !await matchesAccount(accountKey)) return { error: 'Check your ChatGPT account.' }
        Object.assign(body, { accountKey, previousTurnId })
      }
      Object.assign(body, { provider: 'openai', connection, mode: 'chat', effort })
    }
    const text = completedText.get(chatId)
    const planImages = text?.turnId === turnId && text.attachments
    if ((reply || planImages) && (!text || text.turnId !== turnId || text.connection !== (body.connection ?? 'openai-api') ||
        text.question !== question || text.reply !== reply || text.model !== model || attachments?.length ||
        text.accountKey !== body.accountKey || text.previousTurnId !== body.previousTurnId || text.effort !== body.effort)) {
      return { error: 'Could not verify the completed reply.' }
    }
    if (planImages) body.attachments = planImages
    const suffix = body.connection === 'chatgpt' ? '/chatgpt' : ''
    const result = await historyRequest(`/${chatId}/turns/${turnId}${suffix}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })
    if (reply && result && !result.error && completedText.get(chatId) === text) completedText.delete(chatId)
    return result
  })

  const turns = createTurnCoordinator()
  const locking = new Set()
  function beginTurn(event, requestId, chatId, providerSignal) {
    if (providerSignal?.aborted) return { error: 'Wait for the OpenAI settings change to finish before sending.' }
    if (locking.has(chatId) || completedImages.has(chatId)) return { error: 'This request is already in progress.' }
    const sender = event.senderFrame
    const turn = turns.begin(requestId, chatId, (id, update) => {
      if (!window.isDestroyed() && sender === window.webContents.mainFrame) {
        window.webContents.send('redstein-update', id, update)
      }
    }, providerSignal)
    if (!turn.error) completedText.delete(chatId)
    return turn
  }
  async function changeCodingChat(chatId, change) {
    if (locking.has(chatId) || completedReplies.some(replies => replies.has(chatId)) || turns.busy(chatId)) {
      return { error: 'Wait for the current reply to finish saving before updating this chat.' }
    }
    locking.add(chatId)
    try {
      return await change()
    } finally {
      locking.delete(chatId)
    }
  }
  ipcMain.handle('desktop-chat-move-to-coding', async (event, chatId, projectId) => {
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(chatId) || !isChatId(projectId)) {
      return { error: 'Invalid chat or Coding project.' }
    }
    return changeCodingChat(chatId, () => historyRequest(`/${chatId}/move-to-coding`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectId })
    }))
  })
  ipcMain.handle('desktop-chat-lock-local', async (event, chatId, previousTurnId, accountOrProject) => {
    const coding = accountOrProject?.workspace === 'coding'
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(chatId)
        || (previousTurnId !== undefined && !isChatId(previousTurnId))
        || (coding ? !isChatId(accountOrProject.projectId) || !isLlamaConnection(accountOrProject.connection)
          : accountOrProject !== undefined && !isChatId(accountOrProject))) {
      return { error: 'Invalid chat request.' }
    }
    if (locking.has(chatId) || turns.busy(chatId)) {
      return { error: 'Wait for the current request to finish.' }
    }
    locking.add(chatId)
    try {
      const scope = coding ? '?workspace=coding' : ''
      const settings = coding
        ? { projectId: accountOrProject.projectId, connection: accountOrProject.connection }
        : { accountKey: accountOrProject }
      const result = await historyRequest(`/${chatId}/local-only${scope}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ previousTurnId, ...settings })
      })
      if (result?.localOnly === true) return { localOnly: true }
      if (result?.error) return { error: result.error }
    } catch {
      return { error: 'Could not mark this chat as local only. Reopen it and try again.' }
    } finally {
      locking.delete(chatId)
    }
    return { error: 'Could not mark this chat as local only. Reopen it and try again.' }
  })
  function stopAllAsks() {
    turns.stopAll()
    for (const replies of completedReplies) replies.clear()
  }
  window.webContents.on('did-start-navigation', details => {
    if (details.isMainFrame && !details.isSameDocument) stopAllAsks()
  })
  window.webContents.on('render-process-gone', stopAllAsks)
  window.webContents.once('destroyed', stopAllAsks)
  ipcMain.handle('stop-redstein', async (event, requestId) => {
    if (event.senderFrame !== window.webContents.mainFrame) return
    for (const replies of completedReplies) {
      for (const [chatId, reply] of replies) {
        if (reply.turnId === requestId) replies.delete(chatId)
      }
    }
    await turns.stop(requestId)
  })
  function textHistory(chat, connection, accountKey, previousTurnId, requestId, model, coding) {
    const llama = isLlamaConnection(connection)
    if (!chat || chat.mode !== 'chat' || !Array.isArray(chat.exchanges)
        || chat.provider !== (llama ? 'llama.cpp' : 'openai')
        || (llama && (!isLlamaConnection(chat.connection) || !isChatId(chat.model) || chat.accountKey != null))
        || (!llama && !['chatgpt', 'openai-api'].includes(chat.connection))
        || (!llama && chat.accountKey != null && chat.accountKey !== accountKey)
        || chat.exchanges.at(-1)?.id !== previousTurnId) return null
    const inherited = llama ? inheritedCount(chat, coding) : 0
    if (inherited < 0) return null
    const canSwitchLocal = llama && chat.localOnly
    if (llama && !canSwitchLocal && (chat.connection !== connection || chat.model !== model)) return null
    const history = []
    const seen = new Set([requestId])
    for (const [index, turn] of chat.exchanges.entries()) {
      const source = turn?.connection ?? chat.connection
      if (llama) {
        if (index >= inherited) {
          if (!isLlamaConnection(turn?.connection) || !isChatId(turn.model)) return null
          if ((!canSwitchLocal || index === chat.exchanges.length - 1) &&
              (turn.connection !== chat.connection || turn.model !== chat.model)) return null
        }
      } else if (isLegacyConnection(source)) {
        if (!validLegacyTurn(turn) || source === 'ollama-uncensored' || index === chat.exchanges.length - 1) return null
      } else if (source === 'chatgpt') {
        if (!isChatId(chat.accountKey)) return null
      } else if (source !== 'openai-api') return null
      if (!isChatId(turn?.id) || seen.has(turn.id)
          || typeof turn.question !== 'string' || !turn.question.trim()
          || typeof turn.reply !== 'string') return null
      if (turn.attachments !== undefined) {
        if (!Array.isArray(turn.attachments)) return null
        if (turn.attachments.length && (llama || turn.connection !== 'chatgpt' || !validChatGPTImages(turn.attachments))) return null
      }
      seen.add(turn.id)
      if (!turn.reply.trim()) {
        if (connection === 'chatgpt' && source === 'openai-api') continue
        return null
      }
      history.push({ role: 'user', content: turn.question }, { role: 'assistant', content: turn.reply })
    }
    return history
  }
  ipcMain.handle('codex-turn', async (event, requestId, input) => {
    if (event.senderFrame !== window.webContents.mainFrame) return { status: 'failed' }
    const chatId = input?.chatId
    if (!isChatId(requestId) || !isChatId(chatId) || input.localFiles !== undefined ||
        input.chatGPTImages !== undefined) return { status: 'invalid' }
    const turn = beginTurn(event, requestId, chatId)
    if (turn.error) return { status: 'busy' }
    try {
      const result = await turn.trackCleanup(runCodexTurn(event, requestId, input, turn.signal, turn.update, codingPrompt))
      if (!turn.current()) return { status: 'failed' }
      if (result.status !== 'success') return result
      completedCodex.set(chatId, {
        connection: input.connection ?? 'chatgpt',
        workspace: input.workspace, projectId: input.projectId,
        turnId: requestId, question: input.prompt, reply: result.text, model: input.model,
        accountKey: input.accountKey, previousTurnId: input.previousTurnId, effort: input.effort,
        threadId: result.threadId, previousThreadId: result.previousThreadId,
      })
      const { outputTokens } = result
      return {
        status: 'success', text: result.text,
        ...(Number.isSafeInteger(outputTokens) && outputTokens >= 0 && { outputTokens }),
      }
    } finally {
      repository.discard(input)
      turn.finish()
    }
  })
  ipcMain.handle('ask-chatgpt', (event, requestId, input) => askText(event, requestId, input, 'chatgpt'))
  ipcMain.handle('ask-llama', (event, requestId, input) => askText(event, requestId, input, 'llama.cpp'))
  ipcMain.handle('preview-local-sheet', (event, file) => {
    if (event.senderFrame !== window.webContents.mainFrame) return { error: 'Cannot preview this spreadsheet.' }
    return previewLocalSheet(file)
  })
  async function askText(event, requestId, input, provider) {
    const llama = provider === 'llama.cpp'
    const { accountKey, model, effort, speed, prompt, chatId, previousTurnId, workspace, projectId } = input ?? {}
    const connection = llama ? input?.connection : 'chatgpt'
    const coding = workspace === 'coding'
    const validSettings = llama
      ? isLlamaConnection(connection) && isChatId(model) && input.accessId === undefined && accountKey === undefined
        && effort === undefined && speed === undefined
        && (input.temporary === undefined || typeof input.temporary === 'boolean')
      : isChatId(accountKey) && (effort === undefined || isReasoningEffort(effort))
        && (speed === undefined || speed === 'fast' || speed === 'ultrafast')
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(requestId) || !validSettings
        || (input?.chatGPTImages !== undefined && (llama || Object.keys(input).some(key =>
          !['chatId', 'previousTurnId', 'accountKey', 'model', 'effort', 'speed', 'prompt', 'chatGPTImages'].includes(key))))
        || (input?.localFiles !== undefined && (!llama || coding || input.imageCheckpoint !== undefined))
        || (input?.imageCheckpoint !== undefined && (!llama || coding || typeof input.imageCheckpoint !== 'string'))
        || (input?.imageSubject !== undefined && (!input.imageCheckpoint || !previousTurnId ||
          typeof input.imageSubject !== 'string' || !input.imageSubject.trim()))
        || (!coding && (input?.contextFiles !== undefined || input?.accessId !== undefined))
        || (coding ? !llama || !isChatId(projectId) : workspace !== undefined || projectId !== undefined)
        || !isChatId(chatId) || (previousTurnId !== undefined && !isChatId(previousTurnId))
        || typeof model !== 'string' || !model.trim() || typeof prompt !== 'string' || !prompt.trim()) {
      return { error: llama ? 'Invalid local model request.' : 'Invalid ChatGPT request.' }
    }
    const attachments = input.localFiles === undefined ? undefined : decodeLocalFiles(input.localFiles, nativeImage)
    if (attachments?.error) return attachments
    const planImages = input.chatGPTImages === undefined ? undefined : encodeChatGPTImages(input.chatGPTImages, nativeImage)
    if (planImages === null) return { error: 'Choose up to four valid images totaling 10 MiB or less.' }
    const turn = beginTurn(event, requestId, chatId)
    if (turn.error) return turn
    const { current, signal } = turn
    function codingStatus(status) {
      if (coding) turn.update({ status })
    }
    const interrupted = llama ? { error: 'llama.cpp did not finish the reply. Try again.' }
      : chatGPTFailure('interrupted')
    try {
      let history
      const path = previousTurnId ? `/${chatId}` : `/${chatId}/route`
      const scope = coding ? '?workspace=coding' : ''
      const project = coding && !previousTurnId ? `&project_id=${projectId}` : ''
      codingStatus('verifying')
      const route = await historyRequest(path + scope + project, { signal })
      if (!current()) return interrupted
      if (coding && route?.projectId !== projectId) return { error: 'Choose an available Coding project before sending.' }
      if (!route || route.error || typeof route.localOnly !== 'boolean' || (!previousTurnId && route.exists !== false)) {
        return { error: 'Could not verify the conversation. Reopen it and try again.' }
      }
      if (route.provider === 'ollama' || isLegacyConnection(route.connection)) {
        return { error: 'This saved conversation is read-only. Start a new chat to send a message.' }
      }
      if (!llama && (route.localOnly || route.provider === 'llama.cpp')) {
        return { error: 'This conversation is local only. Start a new chat to use OpenAI.' }
      }
      if (coding && !route.localOnly) {
        return { error: 'Mark this Coding chat as local only before using a local model.' }
      }
      if (attachments && !route.localOnly) {
        return { error: 'Mark this chat as local only before sending files to a local model.' }
      }
      if (connection === 'llama-cpp-uncensored' && route.localOnly !== true) {
        return { error: 'Mark this chat as local only before using an Uncensored model.' }
      }
      if (previousTurnId) {
        history = textHistory(route, connection, accountKey, previousTurnId, requestId, model, coding)
        if (!history && route.exchanges?.some(turn => turn?.connection === 'openai-api' && turn.attachments?.length)) {
          return { error: 'This chat contains attachments. Continue with the OpenAI API or start a new chat.' }
        }
        if (llama && !history) return { error: 'Could not verify the local conversation. Reopen it and try again.' }
        if (!history) return { error: 'Could not verify the conversation for this account. Reopen the chat and try again.' }
      }
      let message = prompt.trim()
      if (input.contextFiles !== undefined) {
        codingStatus('reading')
        const result = await codingPrompt(event, input, signal)
        if (!current()) return interrupted
        if (result.error) return result
        if (result.allowed && !await result.allowed()) return { error: 'Repository access changed. Check permissions again.' }
        message = result.prompt
      }
      if (llama && input.imageCheckpoint !== undefined) {
        const imagePrompt = input.imageSubject ?? message
        if (message.length > 4000 || imagePrompt.length > 4000) return { error: 'Use an image prompt of up to 4,000 characters.' }
        if (input.imageSubject !== undefined) {
          const previous = route.exchanges.at(-1)
          if (previous.replyImage || previous.connection !== connection || previous.model !== model ||
              !previous.question.replace(/\s+/g, ' ').includes(imagePrompt)) {
            return { error: 'Could not verify the previous image subject. Reopen the chat and try again.' }
          }
        }
        let png
        let storage
        try {
          storage = await imageFolder.prepare()
        } catch {
          return { error: 'Check image storage and the generated images folder in Settings > Local > Image tools.' }
        }
        try {
          await comfyReady
          if (!current()) return interrupted
          let visualPrompt = imagePrompt
          if (!/^\/image\s/i.test(imagePrompt) && !images.isRandomImage(imagePrompt)) {
            visualPrompt = await turn.trackCleanup(interpretImagePrompt({
              runtime, connection, model, subject: imagePrompt, signal,
            }).catch(() => imagePrompt))
            if (!current()) return interrupted
          }
          png = await turn.trackCleanup(images.generateImage({
            prompt: visualPrompt, checkpoint: input.imageCheckpoint, signal,
            preview: storage.mode !== 'both' || !!storage.folder, discardPreview, nativeImage,
          }))
        } catch {
          return { error: 'Could not create the image locally. Check ComfyUI and the checkpoint in Settings > Local > Image tools.' }
        }
        if (!current()) return interrupted
        const reply = 'Created an image locally with ' + input.imageCheckpoint + '.'
        let replyImageRef
        if (storage.mode !== 'database' && storage.folder) {
          try {
            replyImageRef = await turn.trackCleanup(imageFolder.save(storage, png, chatId, requestId, signal))
          } catch {
            if (storage.mode === 'folder') {
              return { error: 'Could not save the PNG. Check the generated images folder in Settings > Local > Image tools.' }
            }
            if (current()) void dialog.showMessageBox(window, {
              type: 'warning', message: 'Could not save the PNG to your folder.',
              detail: 'Download the image from Canvas and check the generated images folder in Settings > Local > Image tools.',
            })
          }
          if (!current()) return interrupted
        }
        completedLlama.set(chatId, {
          turnId: requestId, connection, model, previousTurnId, question: prompt.trim(), reply,
          ...(storage.mode === 'folder' ? { replyImageRef } : { replyImage: png.toString('base64') }),
        })
        return { reply, replyImage: true }
      }
      if (!llama || coding) {
        const contextError = chatGPTContextError(message, history)
        if (contextError) return { error: contextError }
      }
      function onDelta(delta) {
        turn.update({ delta })
      }
      if (llama) {
        codingStatus('requesting')
        const request = { connection, model, prompt: message, history: history ?? [], signal, onDelta, coding }
        request.localOnly = route.localOnly
        if (coding) {
          request.recheckAfterWait = async () => {
            const latest = await historyRequest(path + scope + project, { signal })
            if (!current()) return interrupted
            if (!isDeepStrictEqual(route, latest)) {
              return { error: 'The Coding conversation or project changed while waiting. Reopen the chat and try again.' }
            }
            if (input.contextFiles === undefined) return
            const reviewed = await codingPrompt(event, input, signal)
            if (reviewed.error) return reviewed
            if (reviewed.prompt !== message) {
              return { error: 'The project sources changed while waiting. Review the files again before sending.' }
            }
          }
        }
        if (input.temporary) request.temporary = true
        if (attachments) request.localFiles = attachments.localFiles
        const result = await turn.trackCleanup(runtime.chat(request))
        if (!current()) return interrupted
        if (result.error) return result
        if (typeof result.reply !== 'string' || !result.reply.trim()) return interrupted
        completedLlama.set(chatId, {
          turnId: requestId, connection, workspace, projectId, model, previousTurnId,
          question: prompt.trim(), reply: result.reply,
        })
        return result
      }
      const result = await chatGPTSignIn.requestText({ accountKey, model, effort, ...(speed && { speed }), prompt: message }, {
        history, signal, onDelta, ...(planImages && { images: planImages }),
      })
      if (!current()) return interrupted
      if (result.error) return chatGPTFailure(result.error)
      if (typeof result.text !== 'string' || !result.text.trim()) return interrupted
      completedText.set(chatId, {
        turnId: requestId, connection, model, accountKey, previousTurnId, effort,
        question: prompt.trim(), reply: result.text, ...(planImages && { attachments: planImages }),
      })
      return completedReply(result.text, result)
    } catch {
      return interrupted
    } finally {
      repository.discard(input)
      turn.finish()
    }
  }
  ipcMain.handle('generate-openai-image', async (event, requestId, input) => {
    const { chatId, prompt, model, previousTurnId } = input ?? {}
    if (event.senderFrame !== window.webContents.mainFrame || !isChatId(requestId) || !isChatId(chatId) ||
        (previousTurnId !== undefined && !isChatId(previousTurnId)) ||
        typeof prompt !== 'string' || !prompt.trim() || typeof model !== 'string' || !model.trim() ||
        Object.keys(input).some(key => !['chatId', 'prompt', 'model', 'previousTurnId'].includes(key))) {
      return { error: 'Invalid OpenAI image request.' }
    }
    const turn = beginTurn(event, requestId, chatId, apiChatSignal())
    if (turn.error) return turn
    try {
      const result = await turn.trackCleanup(historyRequest(`/${chatId}/generate-image`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: turn.signal,
        body: JSON.stringify({ prompt: prompt.trim(), model, previousTurnId }),
      }, 240000))
      if (!turn.current()) return { error: 'Image generation stopped.' }
      if (result?.error) return { error: result.error }
      if (!valid1024Image(result?.image) || typeof result.reply !== 'string' || !result.reply.trim()) {
        return { error: 'OpenAI did not return a usable image.' }
      }
      completedImages.set(chatId, {
        turnId: requestId, question: prompt.trim(), model, previousTurnId, png: result.image, reply: result.reply,
      })
      return { reply: result.reply, replyImage: true }
    } finally {
      turn.finish()
    }
  })
  ipcMain.handle('ask-redstein', async (event, question, chatId, requestId, model, reasoningEffort, accountKey, speed) => {
    if (event.senderFrame !== window.webContents.mainFrame || typeof question !== 'string' || !question.trim()
        || !isChatId(chatId) || !isChatId(requestId)) {
      return { error: 'Enter a question to send.' }
    }
    if (typeof model !== 'string' || !model.trim()) {
      return { error: 'Select a valid model.' }
    }
    if (reasoningEffort !== undefined && typeof reasoningEffort !== 'string') {
      return { error: 'Select a valid intelligence level.' }
    }
    if (speed !== undefined && speed !== 'fast' && speed !== 'ultrafast') {
      return { error: 'Select a valid speed.' }
    }
    const turn = beginTurn(event, requestId, chatId, apiChatSignal())
    if (turn.error) return turn
    try {
      if (accountKey !== undefined && !await matchesAccount(accountKey)) return { error: 'Check your ChatGPT account.' }
      if (!turn.current()) return { error: 'Reply stopped.' }
      const result = await apiRequest('ask', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
        body: JSON.stringify({
          question: question.trim(), chat_id: chatId, turn_id: requestId, model, reasoning_effort: reasoningEffort,
          account_key: accountKey, speed
        }),
        signal: turn.signal
      }, 300000, turn.update)
      if (!turn.current()) return { error: 'Reply stopped.' }
      if (result.error) return result
      const reply = result.data?.reply
      if (typeof reply !== 'string' || !reply.trim()) return { error: 'No reply was received. Try again.' }
      completedText.set(chatId, {
        turnId: requestId, connection: 'openai-api', model, accountKey, effort: reasoningEffort,
        question: question.trim(), reply,
      })
      return completedReply(reply, result.data)
    } finally {
      turn.finish()
    }
  })
}

module.exports = { registerChatHandlers }
