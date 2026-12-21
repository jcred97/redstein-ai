function validThreadId(value) {
  return typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value)
}

function codexContext(chat, { previousTurnId, accountKey, model, prompt, connection = 'chatgpt', workspace }, requestId) {
  const conflict = { status: 'conflict' }
  if (!chat || chat.localOnly !== false || chat.provider !== 'openai' || chat.connection !== connection ||
      chat.mode !== 'codex' || !validThreadId(chat.codexThreadId) || !Array.isArray(chat.exchanges) ||
      !chat.exchanges.length || chat.exchanges.at(-1)?.id !== previousTurnId ||
      chat.exchanges.at(-1)?.model !== chat.model) return conflict
  if (connection === 'openai-api' ? chat.accountKey != null : chat.accountKey !== accountKey) return { status: 'unauthorized' }

  const history = []
  const seen = new Set([requestId])
  let remaining = 64000 - prompt.length
  for (const turn of chat.exchanges) {
    if (!validThreadId(turn?.id) || seen.has(turn.id) || turn.connection !== connection ||
        typeof turn.model !== 'string' || !turn.model.trim() || turn.attachments?.length ||
        (workspace !== 'coding' && turn.model !== model) ||
        typeof turn.question !== 'string' || !turn.question.trim() ||
        typeof turn.reply !== 'string' || !turn.reply.trim()) return conflict
    seen.add(turn.id)
    remaining -= turn.question.length + turn.reply.length
    if (remaining < 0) return { status: 'context-limit' }
    history.push({ role: 'user', content: turn.question }, { role: 'assistant', content: turn.reply })
  }
  return { threadId: chat.codexThreadId, history }
}

module.exports = { codexContext, validThreadId }
