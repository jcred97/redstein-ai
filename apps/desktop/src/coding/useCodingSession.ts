import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import type { ChatSummary } from '../bridge/chat'
import { modelName } from '../shared/modelName'
import { chatGPTTitle } from '../chat/session/chatGPTTitle'
import type { CodingChat, CodingStatus } from './useCodingHistory'
import type { ChatGPTModel } from '../bridge/models'
import { useChatSession } from '../chat/session/useChatSession'

type CodingChoice =
  | { connection: 'chatgpt'; model: ChatGPTModel; accountKey: string }
  | { connection: 'openai-api'; model: string }
  | { connection: 'ollama-uncensored'; model: string }

export function useCodingSession(
  chat: CodingChat, active: boolean, projectId: string | undefined,
  onSaved: (summary: ChatSummary) => void,
  updateStatus: (id: string, status: CodingStatus | null) => void,
) {
  const { id: chatId, saved } = chat
  const [choice, setChoice] = useState<CodingChoice | undefined>(() => {
    if (!saved) return
    if (saved.connection !== 'chatgpt') return { connection: saved.connection, model: saved.model }
    return { connection: saved.connection, model: { slug: saved.model, displayName: modelName(saved.model) },
      accountKey: saved.accountKey }
  })
  const session = useChatSession({
    chatId, initialExchanges: saved?.exchanges ?? [],
    initialConnection: saved?.connection, initialAccountKey: saved?.accountKey,
    async saveTurn(turn) {
      const local = turn.connection === 'ollama-uncensored'
      const api = turn.connection === 'openai-api' && !turn.accountKey
      const plan = turn.connection === 'chatgpt' && !!turn.accountKey
      if (!projectId || (!local && (turn.mode !== 'codex' || (!api && !plan)))) {
        throw new Error('Missing Coding project or account.')
      }
      const result = await window.desktopChats.save(
        chatId, turn.id, turn.question, turn.reply, turn.model, undefined, projectId,
        local ? { workspace: 'coding', connection: 'ollama-uncensored', previousTurnId: turn.previousTurnId }
          : { workspace: 'coding', connection: turn.connection, mode: 'codex', previousTurnId: turn.previousTurnId,
            ...(plan && { accountKey: turn.accountKey }) }
      )
      if ('error' in result) throw new Error(result.error)
      onSaved({ id: chatId, projectId, title: result.title, updatedAt: result.updatedAt,
        ...(local ? { provider: 'ollama', connection: 'ollama-uncensored', mode: 'chat', localOnly: true }
          : { provider: 'openai', connection: turn.connection, mode: 'codex' }) })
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
  const [available, setAvailable] = useState(false)
  useLayoutEffect(() => {
    if (!active) setAvailable(false)
  }, [active])

  const onCatalog = useCallback((owner: string, preference: string | null, models: ChatGPTModel[]) => {
    if (bound || busy || !active || (choice && choice.connection !== 'chatgpt')) return
    const slug = choice ? choice.model.slug : preference
    const match = (!choice || choice.accountKey === owner) && models.find(item => item.slug === slug)
    setAvailable(!!match)
    if (match && (!choice || choice.model.displayName !== match.displayName)) {
      setChoice({ connection: 'chatgpt', accountKey: owner, model: match })
    }
  }, [active, bound, busy, choice])

  const model = choice?.connection === 'chatgpt' && (bound || available) ? choice.model : undefined
  const localModel = choice?.connection === 'ollama-uncensored' ? choice.model : undefined
  const apiModel = choice?.connection === 'openai-api' ? choice.model : undefined
  const ready = !!localModel || (!session.localOnly && (!!apiModel || (!!model && (!bound || verified === true))))
  const canSend = !busy && ready && !!projectId && !!session.question.trim()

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
    if (choice.connection === 'openai-api') {
      void session.sendPlan({ ...choice, projectId, mode: 'codex' })
      return
    }
    if (choice.connection === 'ollama-uncensored') {
      void session.sendPlan({ ...choice, projectId })
      return
    }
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
    busy, bound, canSend, send, model, apiModel, localModel, localOnly: session.localOnly, onCatalog,
    chooseApi(model: string) {
      if (!busy && !bound && !session.localOnly) setChoice({ connection: 'openai-api', model })
    },
    choose(model: ChatGPTModel, accountKey: string) {
      if (busy || bound || session.localOnly) return
      setChoice({ connection: 'chatgpt', model, accountKey })
      setAvailable(true)
    },
    chooseLocal(model: string) {
      if (!busy && !bound) setChoice({ connection: 'ollama-uncensored', model })
    },
  }
}
