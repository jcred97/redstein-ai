function isLegacyConnection(connection) {
  return connection === 'ollama' || connection === 'ollama-uncensored'
}

function validLegacyTurn(turn) {
  return isLegacyConnection(turn?.connection) && typeof turn.model === 'string' && !!turn.model.trim() &&
    !/embed|[:-]cloud$/i.test(turn.model) &&
    /uncensored|abliterated/i.test(turn.model) === (turn.connection === 'ollama-uncensored')
}

function inheritedCount(chat, coding) {
  if (chat.inheritedThrough === undefined) return 0
  const count = chat.exchanges.findIndex(turn => turn?.id === chat.inheritedThrough) + 1
  const last = chat.exchanges[count - 1]
  const uncensored = last?.connection === 'ollama-uncensored'
  if (!last || typeof chat.localOnly !== 'boolean' || (coding && chat.localOnly !== uncensored) ||
      ((coding || count === chat.exchanges.length) && uncensored !== (chat.connection === 'llama-cpp-uncensored'))) return -1
  for (let i = 0; i < count; i++) {
    const turn = chat.exchanges[i]
    if (!validLegacyTurn(turn) || (turn.connection === 'ollama-uncensored' && !chat.localOnly) ||
        (coding && turn.connection !== last.connection)) return -1
  }
  return count
}

module.exports = { isLegacyConnection, validLegacyTurn, inheritedCount }
