import type { ChatSummary, LoadedChat } from '../../bridge/chat'
import type { ProjectWorkspace } from '../../bridge/projects'
import { isLlama, isOllama, isUncensored } from '../models/localConnections'

const modelId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export function verifyLlamaChat(chat: LoadedChat, summary: ChatSummary | undefined, workspace: ProjectWorkspace) {
  const { connection, model, exchanges, inheritedThrough, localOnly } = chat
  const canSwitch = localOnly
  if (!isLlama(connection) || chat.provider !== 'llama.cpp' || chat.mode !== 'chat' || chat.accountKey ||
      !model || !modelId.test(model) ||
      typeof localOnly !== 'boolean' || (isUncensored(connection) && !localOnly) ||
      !exchanges.length || new Set(exchanges.map(turn => turn.id)).size !== exchanges.length) return false
  if (summary && (summary.connection !== connection || summary.provider !== chat.provider ||
      summary.mode !== chat.mode || summary.accountKey || (summary.projectId ?? null) !== (chat.projectId ?? null) ||
      (summary.model !== undefined && summary.model !== model) ||
      (!canSwitch && summary.localOnly !== undefined && summary.localOnly !== localOnly))) return false

  const lastCopied = exchanges.findIndex(turn => turn.id === inheritedThrough)
  if (inheritedThrough !== undefined && lastCopied < 0) return false
  return exchanges.every((turn, index) => {
    if (!turn.id || !turn.question.trim() || !turn.reply.trim() || turn.attachments?.length) return false
    if (index > lastCopied) {
      if (canSwitch && index < exchanges.length - 1) return isLlama(turn.connection) && modelId.test(turn.model ?? '')
      return turn.connection === connection && turn.model === model
    }
    if (!isOllama(turn.connection) || !turn.model?.trim() || (isUncensored(turn.connection) && !localOnly)) return false
    if (workspace === 'coding' && turn.connection !== exchanges[lastCopied].connection) return false
    return index < exchanges.length - 1 || isUncensored(turn.connection) === isUncensored(connection)
  })
}
