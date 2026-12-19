import { useState } from 'react'
import type { ChatGPTModel } from '../bridge/models'
import { useChatSession } from '../chat/session/useChatSession'

export function useCodingSession(chatId: string, projectId?: string) {
  const [choice, setChoice] = useState<{ model: ChatGPTModel; accountKey: string }>()
  const session = useChatSession({
    chatId, initialExchanges: [],
    async saveTurn(turn) {
      if (!projectId || turn.mode !== 'codex' || !turn.accountKey) throw new Error('Missing Coding project or account.')
      const result = await window.desktopChats.save(
        chatId, turn.id, turn.question, turn.reply, turn.model, undefined, projectId,
        { workspace: 'coding', connection: 'chatgpt', mode: 'codex', accountKey: turn.accountKey, previousTurnId: turn.previousTurnId }
      )
      if ('error' in result) throw new Error(result.error)
      return result
    },
  })
  const busy = !!session.pending || session.historyBusy || !!session.retrySave
  const bound = !!session.connection
  const canSend = !busy && !!projectId && !!choice && !!session.question.trim()

  function send() {
    if (!canSend || !choice || !projectId) return
    void session.sendPlan({
      connection: 'chatgpt', mode: 'codex', projectId,
      model: choice.model.slug, accountKey: choice.accountKey,
    })
  }

  return {
    question: session.question, changeQuestion: session.changeQuestion, exchanges: session.exchanges,
    pending: session.pending, historyBusy: session.historyBusy, canSkipAnimation: session.canSkipAnimation,
    stop: session.stop, error: session.error, retrySave: session.retrySave,
    busy, bound, canSend, send, model: choice?.model,
    choose(model: ChatGPTModel, accountKey: string) {
      if (!busy && !bound) setChoice({ model, accountKey })
    },
  }
}
