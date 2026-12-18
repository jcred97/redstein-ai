import { useEffect, useRef, useState } from 'react'
import type { Attachment } from '../../bridge/attachments'
import type { ActivityEvent, ChatGPTFailureReason, ChatSaveOptions, Exchange, MessageTimes } from '../../bridge/chat'
import type { ApiChoice, PlanRequest } from '../models/useChatBinding'
import { motionEnabled } from '../../shared/hooks/useMotionPreference'
import { CHARACTER_DELAY_MS } from '../../shared/motion'

export type SavedTurn = Exchange & ChatSaveOptions & { chatId: string; model: string; files?: Attachment[]; completed?: boolean }
type IncomingReply = { id: string; chatId: string; question: string; model: string; text: string; shown: number; complete: boolean; plan: boolean }
const CHECKPOINT_INTERVAL_MS = 1500

function visibleTurn(reply: IncomingReply): SavedTurn {
  const { id, chatId, question, model, text, shown } = reply
  return { id, chatId, question, model, reply: text.slice(0, shown), connection: 'openai-api' }
}

type ChatSessionOptions = {
  chatId: string
  initialExchanges: Exchange[]
  saveTurn: (turn: SavedTurn) => Promise<MessageTimes>
}

export function useChatSession({ chatId, initialExchanges, saveTurn }: ChatSessionOptions) {
  const [historyBusy, setHistoryBusy] = useState(false)
  const [question, setQuestion] = useState('')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [usageLimit, setUsageLimit] = useState(false)
  const lastSavedId = useRef(initialExchanges.at(-1)?.id)
  const [exchanges, setExchanges] = useState(initialExchanges)
  const [unsavedTurn, setUnsavedTurn] = useState<SavedTurn | null>(null)
  const incoming = useRef<IncomingReply | null>(null)
  const retryTurn = useRef<Exchange | null>(null)
  const checkpoint = useRef<Promise<void> | null>(null)
  const hasUnsavedReply = useRef(false)

  useEffect(() => {
    function guard(event: BeforeUnloadEvent) {
      if (!hasUnsavedReply.current) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [])

  async function saveReply(turn: SavedTurn) {
    hasUnsavedReply.current = true
    setHistoryBusy(true)
    try {
      await checkpoint.current
      const { questionAt, replyAt } = await saveTurn(turn)
      if (turn.connection === 'chatgpt') lastSavedId.current = turn.id
      hasUnsavedReply.current = false
      if (questionAt || replyAt) setExchanges(previous => previous.map(item =>
        item.id === turn.id ? { ...item, questionAt: questionAt ?? item.questionAt, replyAt: replyAt ?? item.replyAt } : item
      ))
      setUnsavedTurn(null)
    } catch (failure) {
      setUnsavedTurn(turn)
      setError(failure instanceof Error ? failure.message : 'Could not save the reply.')
    } finally {
      setHistoryBusy(false)
    }
  }

  function showReply(id: string, text: string) {
    setExchanges(previous => previous.map(exchange =>
      exchange.id === id ? { ...exchange, reply: text } : exchange
    ))
  }

  function updateActivity(id: string, stage: ActivityEvent['stage'] | null) {
    const at = Date.now()
    setExchanges(previous => previous.map(exchange => {
      if (exchange.id !== id) return exchange
      if (!stage) return { ...exchange, activity: undefined }
      const events = exchange.activity ?? []
      if (events.at(-1)?.stage === stage) return exchange
      return { ...exchange, activity: [...events, { stage, at }] }
    }))
  }

  useEffect(() => window.onRedsteinUpdate((requestId, update) => {
    const reply = incoming.current
    if (reply?.id !== requestId || reply.complete) return
    if ('delta' in update) {
      if (!reply.text && update.delta) updateActivity(requestId, 'writing')
      reply.text += update.delta
    } else updateActivity(requestId, update.status)
  }), [])

  useEffect(() => {
    if (!pending) return
    let nextCheckpoint = Date.now() + CHECKPOINT_INTERVAL_MS
    let savedLength = 0
    const timer = window.setInterval(() => {
      const reply = incoming.current
      if (!reply || reply.id !== pending) return
      const next = reply.text.codePointAt(reply.shown)
      if (next !== undefined) {
        reply.shown = motionEnabled() ? reply.shown + String.fromCodePoint(next).length : reply.text.length
        if (!reply.complete && !reply.plan) hasUnsavedReply.current = true
        showReply(pending, reply.text.slice(0, reply.shown))
      }
      if (reply.complete && reply.shown >= reply.text.length) {
        incoming.current = null
        setPending('')
      } else if (!reply.plan && !reply.complete && reply.shown > savedLength && !checkpoint.current && Date.now() >= nextCheckpoint) {
        const length = reply.shown
        nextCheckpoint = Date.now() + CHECKPOINT_INTERVAL_MS
        checkpoint.current = window.desktopChats.save(reply.chatId, reply.id, reply.question, reply.text.slice(0, length), reply.model)
          .then(result => {
            if ('error' in result) return
            savedLength = length
            if (incoming.current === reply && !reply.complete && reply.shown === length) {
              hasUnsavedReply.current = false
            }
          })
          .catch(() => {})
          .finally(() => { checkpoint.current = null })
      }
    }, CHARACTER_DELAY_MS)
    return () => window.clearInterval(timer)
  }, [pending])

  function savedRetryForDraft() {
    const latest = exchanges.at(-1)
    if (latest && latest.id === retryTurn.current?.id && latest.question === question.trim()) return latest
  }

  function beginReply(requestId: string, submitted: string, model: string, plan: boolean, saved?: Exchange) {
    retryTurn.current = null
    const reply: IncomingReply = {
      id: requestId, chatId, question: plan ? question : submitted, model,
      text: '', shown: 0, complete: false, plan,
    }
    setPending(requestId)
    const exchange: Exchange = {
      id: requestId, question: submitted, reply: '', model,
      attachments: saved?.attachments,
      activity: [{ stage: 'started', at: Date.now() }],
    }
    setExchanges(previous => saved
      ? previous.map(item => item.id === requestId ? { ...exchange, questionAt: item.questionAt } : item)
      : [...previous, exchange])
    setError('')
    setUsageLimit(false)
    return reply
  }

  function finishReply(reply: IncomingReply, text: string) {
    reply.text = text
    reply.complete = true
    updateActivity(reply.id, 'received')
  }

  async function sendPlan(request: PlanRequest, onFailure: (reason: ChatGPTFailureReason, notice: string) => void) {
    const prompt = question.trim()
    if (!prompt || incoming.current || historyBusy || unsavedTurn) return
    const reply = beginReply(crypto.randomUUID(), prompt, request.model, true)
    incoming.current = reply
    setQuestion('')
    const previousTurnId = lastSavedId.current
    const result = await window.askChatGPT(reply.id, { ...request, prompt, chatId, previousTurnId })
      .catch(() => ({ error: 'ChatGPT could not complete the reply. Try again.', reason: undefined }))
    if (incoming.current !== reply) return
    if ('error' in result) {
      incoming.current = null
      setPending('')
      setExchanges(previous => previous.filter(item => item.id !== reply.id))
      setQuestion(question)
      if (result.reason && result.reason !== 'usage-limit') {
        onFailure(result.reason, result.error)
        return
      }
      setUsageLimit(result.reason === 'usage-limit')
      setError(result.error)
      return
    }
    finishReply(reply, result.reply)
    void saveReply({
      chatId, id: reply.id, question: prompt, reply: result.reply, completed: true,
      connection: 'chatgpt', accountKey: request.accountKey, previousTurnId, model: request.model, effort: request.effort,
    })
  }

  async function send(request: ApiChoice, onSent: () => void, saved?: Exchange, files?: Attachment[]) {
    if (request.connection !== 'openai-api') return
    const { model, effort } = request
    const submitted = saved?.question ?? question.trim()
    if (!submitted || incoming.current || historyBusy || unsavedTurn || !model) return
    const preserveDraft = !!saved && !!question.trim() && question.trim() !== submitted
    const failed = retryTurn.current
    const retry = !files && failed?.question === submitted && failed.model === model
    const requestId = saved?.id ?? (retry ? failed.id : crypto.randomUUID())
    const reply = beginReply(requestId, submitted, model, false, saved)
    incoming.current = reply
    if (!preserveDraft) setQuestion('')
    setHistoryBusy(true)
    try {
      const { questionAt } = saved ?? await saveTurn({
        chatId, id: requestId, question: submitted, model, files, reply: '', connection: 'openai-api', effort,
      })
      const attachments = saved?.attachments ?? files?.map(({ name, mime, size }) => ({ name, mime, size }))
      setExchanges(previous => previous.map(item =>
        item.id === requestId ? { ...item, model, attachments, questionAt: questionAt ?? item.questionAt } : item
      ))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save this question.')
      retryTurn.current = files ? null : { id: requestId, question: submitted, model, reply: '' }
      setExchanges(current => current.filter(exchange => exchange.id !== requestId))
      incoming.current = null
      setPending('')
      setQuestion(submitted)
      return
    } finally {
      setHistoryBusy(false)
    }
    try {
      onSent()
      const result = await window.askRedstein(submitted, chatId, requestId, model, effort)
      if (incoming.current !== reply) return
      if ('error' in result) {
        throw new Error(result.error)
      }
      finishReply(reply, result.reply)
      void saveReply({
        chatId, id: requestId, question: submitted, model, reply: result.reply, completed: true,
        connection: 'openai-api', effort,
      })
    } catch (failure) {
      if (incoming.current !== reply) return
      updateActivity(requestId, null)
      incoming.current = null
      setPending('')
      if (!reply.shown && !files?.length && !saved?.attachments?.length) {
        retryTurn.current = { id: requestId, question: submitted, model, reply: '' }
        if (!preserveDraft) setQuestion(submitted)
      }
      setError(failure instanceof Error ? failure.message : 'Could not send the question. Try again.')
      if (reply.shown) await saveReply(visibleTurn(reply))
    }
  }

  async function stop() {
    const reply = incoming.current
    if (!reply || (historyBusy && !reply.complete)) return
    incoming.current = null
    setPending('')
    if (reply.complete) {
      showReply(reply.id, reply.text)
      return
    }
    if (reply.plan) {
      const visible = exchanges.find(item => item.id === reply.id)?.reply
      if (visible?.trim()) {
        showReply(reply.id, visible)
        updateActivity(reply.id, 'stopped')
      } else {
        setExchanges(previous => previous.filter(item => item.id !== reply.id))
        setQuestion(reply.question)
      }
    } else {
      updateActivity(reply.id, null)
    }
    setHistoryBusy(true)
    try {
      await window.stopRedstein(reply.id)
    } catch {
      setError('The cancellation could not be confirmed.')
    } finally {
      if (!reply.plan && reply.shown) {
        await saveReply(visibleTurn(reply))
      } else {
        setHistoryBusy(false)
      }
    }
  }

  function changeQuestion(value: string) {
    setQuestion(value)
    setError('')
    setUsageLimit(false)
  }

  function retrySave() {
    if (!unsavedTurn || historyBusy) return
    setError('')
    void saveReply(unsavedTurn)
  }

  return {
    question, changeQuestion, exchanges, pending, historyBusy, error, usageLimit,
    canSkipAnimation: !!pending && exchanges.at(-1)?.activity?.at(-1)?.stage === 'received',
    send, sendPlan, stop, savedRetryForDraft, retrySave: unsavedTurn ? retrySave : undefined,
  }
}
