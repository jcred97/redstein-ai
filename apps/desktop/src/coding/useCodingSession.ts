import { useEffect, useLayoutEffect, useState } from 'react'
import type { ChatSummary } from '../bridge/chat'
import { modelName } from '../shared/modelName'
import { chatGPTTitle } from '../chat/session/chatGPTTitle'
import type { CodingChat, CodingStatus } from './useCodingHistory'
import type { ChatGPTModel } from '../bridge/models'
import { useChatSession } from '../chat/session/useChatSession'

export function useCodingSession(
  chat: CodingChat, active: boolean, projectId: string | undefined,
  onSaved: (summary: ChatSummary) => void,
  updateStatus: (id: string, status: CodingStatus | null) => void,
) {
  const { id: chatId, saved } = chat
  const [choice, setChoice] = useState<{ model: ChatGPTModel; accountKey: string } | undefined>(() =>
    saved && { model: { slug: saved.model, displayName: modelName(saved.model) }, accountKey: saved.accountKey })
  const session = useChatSession({
    chatId, initialExchanges: saved?.exchanges ?? [],
    initialConnection: saved ? 'chatgpt' : undefined, initialAccountKey: saved?.accountKey,
    async saveTurn(turn) {
      if (!projectId || turn.mode !== 'codex' || !turn.accountKey) throw new Error('Missing Coding project or account.')
      const result = await window.desktopChats.save(
        chatId, turn.id, turn.question, turn.reply, turn.model, undefined, projectId,
        { workspace: 'coding', connection: 'chatgpt', mode: 'codex', accountKey: turn.accountKey, previousTurnId: turn.previousTurnId }
      )
      if ('error' in result) throw new Error(result.error)
      onSaved({ id: chatId, projectId, title: result.title, updatedAt: result.updatedAt,
        provider: 'openai', connection: 'chatgpt', mode: 'codex' })
      return result
    },
  })
  const busy = !!session.pending || session.historyBusy || !!session.retrySave
  const bound = !!session.connection
  const [verified, setVerified] = useState<boolean>()
  const accountKey = session.accountKey
  useEffect(() => {
    setVerified(undefined)
    if (!active || !bound || !accountKey) return
    let cancelled = false
    window.codexModelPreference.read().then(result => {
      if (!cancelled) setVerified('accountKey' in result && result.accountKey === accountKey)
    }).catch(() => { if (!cancelled) setVerified(false) })
    return () => { cancelled = true }
  }, [active, bound, accountKey])
  const canSend = !busy && (!bound || verified === true) && !!projectId && !!choice && !!session.question.trim()

  const draft = chatGPTTitle(session.question)
  const temporary = !bound && session.exchanges.length ? chatGPTTitle(session.exchanges[0].question) : ''
  const stopped = session.exchanges.some(turn => turn.activity?.at(-1)?.stage === 'stopped')
  useLayoutEffect(() => {
    updateStatus(chatId, busy || draft || stopped
      ? { projectId: chat.projectId, busy, draft, temporary }
      : null)
  }, [chatId, chat.projectId, busy, bound, draft, temporary, stopped, updateStatus])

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
    stop: session.stop, retrySave: session.retrySave,
    error: session.error || (verified === false ? 'Sign in with the original ChatGPT account to continue.' : ''),
    busy, bound, canSend, send, model: choice?.model,
    choose(model: ChatGPTModel, accountKey: string) {
      if (!busy && !bound) setChoice({ model, accountKey })
    },
  }
}
