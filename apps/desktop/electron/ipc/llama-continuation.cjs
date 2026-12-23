const { randomUUID } = require('node:crypto')
const { isOllamaConnection, validOllamaModel } = require('./ollama.cjs')

function validOllamaPrefix(chat, count, coding) {
  const last = chat.exchanges[count - 1]
  const uncensored = last?.connection === 'ollama-uncensored'
  if (!last || typeof chat.localOnly !== 'boolean' || (coding && chat.localOnly !== uncensored)) return false
  for (let i = 0; i < count; i++) {
    const turn = chat.exchanges[i]
    if (!isOllamaConnection(turn?.connection) || !validOllamaModel(turn.model, turn.connection) ||
        (turn.connection === 'ollama-uncensored' && !chat.localOnly) ||
        (coding && turn.connection !== last.connection)) return false
  }
  return true
}

function inheritedCount(chat, coding) {
  if (chat.inheritedThrough === undefined) return 0
  const count = chat.exchanges.findIndex(turn => turn?.id === chat.inheritedThrough) + 1
  if (!validOllamaPrefix(chat, count, coding)) return -1
  const uncensored = chat.exchanges[count - 1].connection === 'ollama-uncensored'
  return uncensored === (chat.connection === 'llama-cpp-uncensored') ? count : -1
}

function registerLlamaContinuation({ ipcMain, window, runtime, historyRequest, isChatId, withChatLock }) {
  const denied = { error: 'Invalid llama.cpp continuation request.' }
  const expired = { error: 'The chat or model changed. Review the continuation again.' }
  const uncertain = { error: 'Could not confirm the copy. Check the chat list before trying again.' }
  let review
  let controller = new AbortController()

  function reset() {
    controller.abort()
    controller = new AbortController()
    review = undefined
  }

  function trusted(event) {
    return !window.isDestroyed() && event.senderFrame && event.senderFrame === window.webContents.mainFrame
  }

  async function inspect(chatId, workspace, signal) {
    const coding = workspace === 'coding'
    const chat = await historyRequest('/' + chatId + '?workspace=' + workspace, { signal })
    signal.throwIfAborted()
    const turns = chat?.exchanges
    const last = Array.isArray(turns) && turns.at(-1)
    if (!last || chat.error || chat.provider !== 'ollama' || !isOllamaConnection(chat.connection) ||
        chat.mode !== 'chat' || chat.accountKey != null || last.connection !== chat.connection ||
        (coding && chat.model !== last.model) || ((coding || chat.projectId != null) && !isChatId(chat.projectId)) ||
        !validOllamaPrefix(chat, turns.length, coding) || new Set(turns.map(t => t.id)).size !== turns.length ||
        turns.some(t => !isChatId(t.id) || t.attachments?.length || typeof t.question !== 'string' ||
          !t.question.trim() || typeof t.reply !== 'string' || !t.reply.trim())) {
      return { error: 'Choose a saved Ollama conversation with only completed local text exchanges.' }
    }
    const uncensored = chat.connection === 'ollama-uncensored'
    const match = await runtime.matchOllama(last.model, uncensored ? 'uncensored' : 'standard', signal)
    signal.throwIfAborted()
    if (match.error) return { error: match.error }
    const body = {
      previousTurnId: last.id, sourceModel: last.model, model: match.id,
      connection: uncensored ? 'llama-cpp-uncensored' : 'llama-cpp', projectId: chat.projectId ?? null,
    }
    const display = {
      sourceModel: last.model, targetName: match.name, localOnly: chat.localOnly,
      turnCount: turns.length, projectId: body.projectId,
    }
    const signature = JSON.stringify([body, display, match.stamp, match.sha256, match.fingerprint])
    return { body, display, signature }
  }

  ipcMain.handle('desktop-chat-preview-llama', async (event, chatId, workspace) => {
    if (!trusted(event) || !isChatId(chatId) || !['chat', 'coding'].includes(workspace)) return denied
    reset()
    const { signal } = controller
    return withChatLock(chatId, async () => {
      try {
        const result = await inspect(chatId, workspace, signal)
        if (signal.aborted || !trusted(event)) return expired
        if (result.error) return result
        const token = randomUUID()
        review = { token, chatId, workspace, signature: result.signature }
        return { token, ...result.display }
      } catch {
        return { error: 'Could not check the chat and loaded model. Reopen the chat and try again.' }
      }
    })
  })

  ipcMain.handle('desktop-chat-cancel-llama', (event, token) => {
    if (trusted(event) && review && review.token === token) reset()
  })

  ipcMain.handle('desktop-chat-continue-llama', async (event, token) => {
    if (!trusted(event)) return denied
    if (!review || review.token !== token) return expired
    const { chatId, workspace, signature } = review
    review = undefined
    const { signal } = controller
    return withChatLock(chatId, async () => {
      try {
        const result = await inspect(chatId, workspace, signal)
        if (signal.aborted || !trusted(event) || result.signature !== signature) return expired
        const saved = await historyRequest('/' + chatId + '/continue-llama?workspace=' + workspace, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(result.body), signal,
        })
        if (!trusted(event) || signal.aborted || !isChatId(saved?.id) || saved.id === chatId ||
            saved.provider !== 'llama.cpp' || saved.mode !== 'chat' || saved.connection !== result.body.connection ||
            saved.model !== result.body.model || saved.localOnly !== result.display.localOnly ||
            (saved.projectId ?? null) !== result.body.projectId) return uncertain
        return saved
      } catch {
        return uncertain
      }
    })
  })
  return reset
}

module.exports = { registerLlamaContinuation, inheritedCount }
