import { useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { ChatComposer } from '../components/chat/ChatComposer'
import { ChatTranscript, type Exchange, type ReplyStatus } from '../components/chat/ChatTranscript'
import { useChatModel } from '../components/chat/ModelPicker'
import { ChatHistory } from './ChatHistory'
import { DeleteChatDialog } from './DeleteChatDialog'
import './ChatScreen.css'

type ChatSummary = { id: string; title: string }
type SavedTurn = Exchange & { chatId: string; model: string; completed?: boolean }
type IncomingReply = { id: string; chatId: string; question: string; model: string; text: string; shown: number; complete: boolean }
const CHARACTER_DELAY_MS = 6

declare global {
  interface Window {
    desktopChats: {
      list(): Promise<{ chats: ChatSummary[] } | { error: string }>
      load(chatId: string): Promise<{ exchanges: Exchange[] } | { error: string }>
      delete(chatId: string): Promise<{ deleted: boolean } | { error: string }>
      save(chatId: string, requestId: string, question: string, reply: string, model?: string): Promise<{ title: string; needs_title: boolean } | { error: string }>
      generateTitle(chatId: string, turnId: string): Promise<{ title: string } | { error: string }>
    }
    askRedstein(question: string, chatId: string, requestId: string, model: string, reasoningEffort: string | undefined): Promise<{ reply: string } | { error: string }>
    openChatSource(href: string): Promise<boolean>
    onRedsteinUpdate(callback: (requestId: string, update: { delta: string } | { status: ReplyStatus }) => void): () => void
    stopRedstein(requestId: string): Promise<void>
  }
}

type SessionStatus = {
  replying: boolean
  saving: boolean
  firstQuestion?: string
  draftTitle?: string
}

export function ChatScreen({ active }: { active: boolean }) {
  const selection = useChatModel(active)

  const [current, setCurrent] = useState<{ id: string; exchanges: Exchange[] }>(
    () => ({ id: crypto.randomUUID(), exchanges: [] })
  )
  const [retained, setRetained] = useState<Record<string, SessionStatus>>({})
  const [historyError, setHistoryError] = useState('')
  const navigation = useRef(0)
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [deleting, setDeleting] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const historyRevision = useRef(0)
  const deletedChats = useRef(new Set<string>())
  const titleRequests = useRef(new Set<string>())

  useEffect(() => {
    if (!active) return
    let cancelled = false
    const revision = historyRevision.current
    deletedChats.current.clear()
    async function refreshHistory() {
      try {
        const result = await window.desktopChats.list()
        if (cancelled) return
        if ('error' in result) throw new Error(result.error)
        setChats(current => {
          if (revision === historyRevision.current) return result.chats
          const known = new Set(current.map(chat => chat.id))
          return [...current, ...result.chats.filter(chat => !known.has(chat.id) && !deletedChats.current.has(chat.id))]
        })
      } catch (failure) {
        if (!cancelled) setHistoryError(failure instanceof Error ? failure.message : 'Could not load recent chats.')
      }
    }
    void refreshHistory()
    return () => { cancelled = true }
  }, [active])

  const saveTurn = useCallback(async (turn: SavedTurn) => {
    const revision = historyRevision.current
    const result = await window.desktopChats.save(turn.chatId, turn.id, turn.question, turn.reply, turn.model)
    if ('error' in result) throw new Error(result.error)
    const historyChanged = revision !== historyRevision.current
    historyRevision.current++
    setChats(current => {
      const existing = current.find(chat => chat.id === turn.chatId)
      const summary = historyChanged && existing ? existing : { id: turn.chatId, title: result.title }
      return [summary, ...current.filter(chat => chat.id !== turn.chatId)]
    })
    if (turn.completed && result.needs_title && !titleRequests.current.has(turn.chatId)) {
      titleRequests.current.add(turn.chatId)
      void window.desktopChats.generateTitle(turn.chatId, turn.id).then(response => {
        if ('error' in response) return
        historyRevision.current++
        setChats(current => current.map(chat => chat.id === turn.chatId ? { ...chat, title: response.title } : chat))
      }).catch(() => {}).finally(() => titleRequests.current.delete(turn.chatId))
    }
  }, [])

  const updateSession = useCallback((id: string, status: SessionStatus | null) => {
    setRetained(previous => {
      if (status) return { ...previous, [id]: status }
      if (!previous[id]) return previous
      const next = { ...previous }
      delete next[id]
      return next
    })
  }, [])

  function newChat() {
    navigation.current++
    setHistoryError('')
    const draft = Object.keys(retained).find(id => id !== current.id && !retained[id].firstQuestion)
    setCurrent({ id: draft ?? crypto.randomUUID(), exchanges: [] })
  }

  async function openChat(id: string) {
    const revision = ++navigation.current
    setHistoryError('')
    if (id === current.id) return
    if (retained[id]) {
      setCurrent({ id, exchanges: [] })
      return
    }
    try {
      const result = await window.desktopChats.load(id)
      if (revision !== navigation.current) return
      if ('error' in result) throw new Error(result.error)
      setCurrent({ id, exchanges: result.exchanges })
    } catch (failure) {
      if (revision === navigation.current) {
        setHistoryError(failure instanceof Error ? failure.message : 'Could not open this chat.')
      }
    }
  }

  async function deleteChat(id: string) {
    if (deleting || retained[id]?.replying || retained[id]?.saving) return
    setDeleteError('')
    setDeleting(true)
    try {
      const result = await window.desktopChats.delete(id)
      if ('error' in result) throw new Error(result.error)
      if (!result.deleted) throw new Error('Could not delete this chat. Try again.')
      setDeleteId(null)
      historyRevision.current++
      deletedChats.current.add(id)
      setChats(current => current.filter(item => item.id !== id))
      updateSession(id, null)
      if (id === current.id) newChat()
    } catch (failure) {
      setDeleteError(failure instanceof Error ? failure.message : 'Could not delete this chat.')
    } finally {
      setDeleting(false)
    }
  }

  const busyIds = new Set<string>()
  const protectedIds = new Set<string>()
  const recents = [...chats]
  for (const [id, session] of Object.entries(retained)) {
    if (session.replying) busyIds.add(id)
    if (session.saving) protectedIds.add(id)
    const title = session.firstQuestion ?? session.draftTitle
    if (title && !chats.some(chat => chat.id === id)) {
      recents.unshift({ id, title })
      protectedIds.add(id)
    }
  }
  const selected = recents.find(chat => chat.id === current.id)
  const chatToDelete = deleteId && chats.find(chat => chat.id === deleteId)
  const sessionIds = new Set([current.id, ...Object.keys(retained)])
  return (
    <div className="chat-layout" hidden={!active}>
      {active && <ChatHistory chats={recents} selectedId={selected?.id ?? null}
        busyIds={busyIds} protectedIds={protectedIds} disabled={deleting}
        onNew={newChat} onOpen={openChat} onDelete={id => {
          navigation.current++
          setDeleteId(id)
        }} />}
      {active && chatToDelete && <DeleteChatDialog title={chatToDelete.title} busy={deleting} error={deleteError}
        onCancel={() => { setDeleteId(null); setDeleteError('') }} onConfirm={() => deleteChat(chatToDelete.id)} />}
      {Array.from(sessionIds, id => (
        <ChatSession key={id} chatId={id} active={active && id === current.id}
          selection={selection}
          initialExchanges={id === current.id ? current.exchanges : []} title={selected?.title}
          saveTurn={saveTurn} updateSession={updateSession} historyError={historyError} />
      ))}
    </div>
  )
}

type ChatSessionProps = {
  selection: ReturnType<typeof useChatModel>
  chatId: string
  active: boolean
  initialExchanges: Exchange[]
  title?: string
  historyError: string
  saveTurn: (turn: SavedTurn) => Promise<void>
  updateSession: (id: string, status: SessionStatus | null) => void
}

function ChatSession({ chatId, active, initialExchanges, title: chatTitle, historyError, saveTurn, updateSession, selection }: ChatSessionProps) {
  const [draftModel, setDraftModel] = useState<string | null>(null)
  const [draftEffort, setDraftEffort] = useState('')
  const choice = draftModel ?? selection.lastSent
  const model = selection.list?.models.includes(choice) ? choice : ''
  const efforts = selection.list?.reasoning_efforts[model] ?? []
  const chosenEffort = draftEffort || selection.lastEfforts[model]
  const effort = efforts.includes(chosenEffort) ? chosenEffort : efforts.includes('medium') ? 'medium' : efforts[0]
  useEffect(() => {
    if (!active) {
      setDraftModel(null)
      setDraftEffort('')
    } else if (draftModel && selection.list && !selection.list.models.includes(draftModel)) setDraftModel('')
  }, [active, draftModel, selection.list])

  const [historyBusy, setHistoryBusy] = useState(false)
  const [question, setQuestion] = useState('')
  const [pending, setPending] = useState('')
  const [replyStatus, setReplyStatus] = useState<ReplyStatus>('thinking')
  const [error, setError] = useState('')
  const [exchanges, setExchanges] = useState(initialExchanges)
  const [unsavedTurn, setUnsavedTurn] = useState<SavedTurn | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const incoming = useRef<IncomingReply | null>(null)
  const retryTurn = useRef<Exchange | null>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const followLatest = useRef(true)
  const checkpoint = useRef<Promise<void> | null>(null)

  const firstQuestion = exchanges[0]?.question
  const keepDraft = Boolean(question || error)
  const draftTitle = !active && !firstQuestion && question.trim()
    ? `Draft · ${question.trim().slice(0, 60)}`
    : undefined
  const saving = historyBusy || !!unsavedTurn
  useLayoutEffect(() => {
    updateSession(chatId, pending || saving || keepDraft
      ? { replying: !!pending, saving, firstQuestion, draftTitle }
      : null)
  }, [chatId, pending, saving, keepDraft, firstQuestion, draftTitle, updateSession])

  const saveVisibleReply = useCallback(async (turn: SavedTurn) => {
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
  }, [saveTurn])

  useEffect(() => window.onRedsteinUpdate((requestId, update) => {
    const reply = incoming.current
    if (reply?.id !== requestId || reply.complete) return
    if ('delta' in update) reply.text += update.delta
    else setReplyStatus(update.status)
  }), [])
  useEffect(() => {
    if (!pending) return
    let nextCheckpoint = Date.now() + 1500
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
        void saveVisibleReply({ id: reply.id, chatId: reply.chatId, question: reply.question, model: reply.model, reply: reply.text, completed: true })
      } else if (reply.shown > savedLength && !checkpoint.current && Date.now() >= nextCheckpoint) {
        const length = reply.shown
        nextCheckpoint = Date.now() + 1500
        checkpoint.current = window.desktopChats.save(reply.chatId, reply.id, reply.question, reply.text.slice(0, length), reply.model)
          .then(result => { if (!('error' in result)) savedLength = length })
          .catch(() => {})
          .finally(() => { checkpoint.current = null })
      }
    }, CHARACTER_DELAY_MS)
    return () => window.clearInterval(timer)
  }, [pending, saveVisibleReply])
  useEffect(() => { if (active) input.current?.focus() }, [active])
  useLayoutEffect(() => {
    followLatest.current = true
  }, [active, chatId])
  useLayoutEffect(() => {
    const log = transcript.current
    if (active && log && followLatest.current) log.scrollTop = log.scrollHeight
  }, [active, chatId, exchanges, pending])

  async function send(event: FormEvent) {
    event.preventDefault()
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
      selection.rememberModel(model, effort)
      setDraftModel(null)
      setDraftEffort('')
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
      if (reply.shown) await saveVisibleReply({ chatId, id: requestId, question: submitted, model: reply.model, reply: reply.text.slice(0, reply.shown) })
    }
  }

  async function stop(event: FormEvent) {
    event.preventDefault()
    const reply = incoming.current
    if (!reply || historyBusy) return
    incoming.current = null
    setPending('')
    input.current?.focus()
    setHistoryBusy(true)
    try {
      if (!reply.complete) await window.stopRedstein(reply.id)
    } catch {
      setError('The cancellation could not be confirmed.')
    } finally {
      if (reply.shown) {
        await saveVisibleReply({ chatId: reply.chatId, id: reply.id, question: reply.question, model: reply.model, reply: reply.text.slice(0, reply.shown) })
      } else {
        setHistoryBusy(false)
      }
    }
  }

  if (!active) return null
  const isNewChat = exchanges.length === 0
  const title = isNewChat ? 'Ask Redstein' : chatTitle ?? exchanges[0].question
  return (
    <main className={isNewChat ? 'chat-screen new-chat-screen' : 'chat-screen'} aria-labelledby="chat-title">
      <h1 id="chat-title" title={isNewChat ? undefined : title}>{title}</h1>
      <ChatTranscript
        ref={transcript}
        exchanges={exchanges}
        pending={pending}
        replyStatus={replyStatus}
        onOpenSource={window.openChatSource}
        onScroll={event => {
          const log = event.currentTarget
          followLatest.current = log.scrollHeight - log.clientHeight - log.scrollTop <= 2
        }}
      />
      <ChatComposer
        compact={isNewChat}
        inputRef={input}
        question={question}
        pending={!!pending}
        historyBusy={historyBusy}
        error={error || historyError}
        selection={selection}
        model={model}
        effort={effort}
        onQuestionChange={value => { setQuestion(value); setError('') }}
        onModelChange={value => {
          if (value !== model) setDraftEffort('')
          setDraftModel(value)
        }}
        onEffortChange={value => { setDraftModel(model); setDraftEffort(value) }}
        onSend={send}
        onStop={stop}
        onRetrySave={unsavedTurn ? () => {
          setError('')
          void saveVisibleReply(unsavedTurn)
        } : undefined}
      />
    </main>
  )
}
