import { useEffect, useEffectEvent, useRef, useState } from 'react'

export type Exchange = { id: string; question: string; reply: string; model?: string | null }
export type ReplyStatus = 'thinking' | 'compacting' | 'searching'
export type SavedTurn = Exchange & { chatId: string; model: string; completed?: boolean }
type IncomingReply = { id: string; chatId: string; question: string; model: string; text: string; shown: number; complete: boolean }
const CHARACTER_DELAY_MS = 6
const CHECKPOINT_INTERVAL_MS = 1500

function visibleTurn(reply: IncomingReply): SavedTurn {
  const { id, chatId, question, model, text, shown } = reply
  return { id, chatId, question, model, reply: text.slice(0, shown) }
}

declare global {
  interface Window {
    askRedstein(question: string, chatId: string, requestId: string, model: string, reasoningEffort: string | undefined): Promise<{ reply: string } | { error: string }>
    onRedsteinUpdate(callback: (requestId: string, update: { delta: string } | { status: ReplyStatus }) => void): () => void
    stopRedstein(requestId: string): Promise<void>
  }
}

type ChatSessionOptions = {
  chatId: string
  initialExchanges: Exchange[]
  saveTurn: (turn: SavedTurn) => Promise<void>
}

export function useChatSession({ chatId, initialExchanges, saveTurn }: ChatSessionOptions) {
  const [historyBusy, setHistoryBusy] = useState(false)
  const [question, setQuestion] = useState('')
  const [pending, setPending] = useState('')
  const [replyStatus, setReplyStatus] = useState<ReplyStatus>('thinking')
  const [error, setError] = useState('')
  const [exchanges, setExchanges] = useState(initialExchanges)
  const [unsavedTurn, setUnsavedTurn] = useState<SavedTurn | null>(null)
  const incoming = useRef<IncomingReply | null>(null)
  const retryTurn = useRef<Exchange | null>(null)
  const checkpoint = useRef<Promise<void> | null>(null)

  async function saveVisibleReply(turn: SavedTurn) {
    setHistoryBusy(true)
    try {
      await checkpoint.current
      await saveTurn(turn)
      setUnsavedTurn(null)
    } catch (failure) {
      setUnsavedTurn(turn)
      setError(failure instanceof Error ? failure.message : 'Could not save the reply.')
    } finally {
      setHistoryBusy(false)
    }
  }

  const saveCompletedReply = useEffectEvent(saveVisibleReply)

  useEffect(() => window.onRedsteinUpdate((requestId, update) => {
    const reply = incoming.current
    if (reply?.id !== requestId || reply.complete) return
    if ('delta' in update) reply.text += update.delta
    else setReplyStatus(update.status)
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
        reply.shown += String.fromCodePoint(next).length
        const visible = reply.text.slice(0, reply.shown)
        setExchanges(previous => previous.map(exchange =>
          exchange.id === pending ? { ...exchange, reply: visible } : exchange
        ))
      }
      if (reply.complete && reply.shown >= reply.text.length) {
        incoming.current = null
        setPending('')
        void saveCompletedReply({ ...visibleTurn(reply), completed: true })
      } else if (reply.shown > savedLength && !checkpoint.current && Date.now() >= nextCheckpoint) {
        const length = reply.shown
        nextCheckpoint = Date.now() + CHECKPOINT_INTERVAL_MS
        checkpoint.current = window.desktopChats.save(reply.chatId, reply.id, reply.question, reply.text.slice(0, length), reply.model)
          .then(result => { if (!('error' in result)) savedLength = length })
          .catch(() => {})
          .finally(() => { checkpoint.current = null })
      }
    }, CHARACTER_DELAY_MS)
    return () => window.clearInterval(timer)
  }, [pending])

  async function send(model: string, effort: string | undefined, onSent: () => void) {
    const submitted = question.trim()
    if (!submitted || incoming.current || historyBusy || unsavedTurn || !model) return
    const failed = retryTurn.current
    const retry = failed?.question === submitted && failed.model === model
    const requestId = retry ? failed.id : crypto.randomUUID()
    const alreadyVisible = retry && exchanges.some(exchange => exchange.id === requestId)
    retryTurn.current = null
    const reply: IncomingReply = { id: requestId, chatId, question: submitted, model, text: '', shown: 0, complete: false }
    incoming.current = reply
    setQuestion('')
    setPending(requestId)
    setReplyStatus('thinking')
    if (!alreadyVisible) {
      setExchanges(previous => [...previous, { id: requestId, question: submitted, reply: '' }])
    }
    setError('')
    setHistoryBusy(true)
    try {
      await saveTurn({ chatId, id: requestId, question: submitted, model, reply: '' })
      setExchanges(previous => previous.map(exchange => exchange.id === requestId ? { ...exchange, model } : exchange))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save this question.')
      retryTurn.current = { id: requestId, question: submitted, model, reply: '' }
      if (!alreadyVisible) setExchanges(current => current.filter(exchange => exchange.id !== requestId))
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
      reply.text = result.reply
      reply.complete = true
    } catch (failure) {
      if (incoming.current !== reply) return
      incoming.current = null
      setPending('')
      if (!reply.shown) {
        retryTurn.current = { id: requestId, question: submitted, model, reply: '' }
        setQuestion(submitted)
      }
      setError(failure instanceof Error ? failure.message : 'Could not send the question. Try again.')
      if (reply.shown) await saveVisibleReply(visibleTurn(reply))
    }
  }

  async function stop() {
    const reply = incoming.current
    if (!reply || historyBusy) return
    incoming.current = null
    setPending('')
    setHistoryBusy(true)
    try {
      if (!reply.complete) await window.stopRedstein(reply.id)
    } catch {
      setError('The cancellation could not be confirmed.')
    } finally {
      if (reply.shown) {
        await saveVisibleReply(visibleTurn(reply))
      } else {
        setHistoryBusy(false)
      }
    }
  }

  function changeQuestion(value: string) {
    setQuestion(value)
    setError('')
  }

  function retrySave() {
    if (!unsavedTurn || historyBusy) return
    setError('')
    void saveVisibleReply(unsavedTurn)
  }

  return {
    question, changeQuestion, exchanges, pending, replyStatus, historyBusy, error,
    send, stop, retrySave: unsavedTurn ? retrySave : undefined,
  }
}
