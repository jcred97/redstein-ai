import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChatComposer } from '../components/chat/ChatComposer'
import { ChatTranscript } from '../components/chat/ChatTranscript'
import { useChatModel } from '../components/chat/ModelPicker'
import { useChatSession, type Exchange, type SavedTurn } from '../hooks/useChatSession'
import { ChatActions, ChatHistory } from './ChatHistory'
import { DeleteChatDialog } from './DeleteChatDialog'
import './ChatScreen.css'

type ChatSummary = { id: string; title: string }

declare global {
  interface Window {
    desktopChats: {
      list(): Promise<{ chats: ChatSummary[] } | { error: string }>
      load(chatId: string): Promise<{ exchanges: Exchange[] } | { error: string }>
      delete(chatId: string): Promise<{ deleted: boolean } | { error: string }>
      save(chatId: string, requestId: string, question: string, reply: string, model?: string): Promise<{ title: string; needs_title: boolean } | { error: string }>
      generateTitle(chatId: string, turnId: string): Promise<{ title: string } | { error: string }>
    }
    openChatSource(href: string): Promise<boolean>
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
  function confirmDelete(id: string) {
    navigation.current++
    setDeleteId(id)
  }

  return (
    <div className="chat-layout" hidden={!active}>
      {active && <ChatHistory chats={recents} selectedId={selected?.id ?? null}
        busyIds={busyIds} protectedIds={protectedIds} disabled={deleting}
        onNew={newChat} onOpen={openChat} onDelete={confirmDelete} />}
      {active && chatToDelete && <DeleteChatDialog title={chatToDelete.title} busy={deleting} error={deleteError}
        onCancel={() => { setDeleteId(null); setDeleteError('') }} onConfirm={() => deleteChat(chatToDelete.id)} />}
      {Array.from(sessionIds, id => (
        <ChatSession key={id} chatId={id} active={active && id === current.id}
          selection={selection}
          initialExchanges={id === current.id ? current.exchanges : []} title={selected?.title}
          onDelete={selected?.id === id && !deleting && !protectedIds.has(id) ? confirmDelete : undefined}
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
  onDelete?: (id: string) => void
  historyError: string
  saveTurn: (turn: SavedTurn) => Promise<void>
  updateSession: (id: string, status: SessionStatus | null) => void
}

function ChatSession({ chatId, active, initialExchanges, title: chatTitle, onDelete, historyError, saveTurn, updateSession, selection }: ChatSessionProps) {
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

  const {
    question, changeQuestion, exchanges, pending, replyStatus, historyBusy, error,
    send, stop, retrySave,
  } = useChatSession({ chatId, initialExchanges, saveTurn })
  const input = useRef<HTMLTextAreaElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const followLatest = useRef(true)

  const firstQuestion = exchanges[0]?.question
  const keepDraft = Boolean(question || error)
  const draftTitle = !active && !firstQuestion && question.trim()
    ? `Draft · ${question.trim().slice(0, 60)}`
    : undefined
  const saving = historyBusy || !!retrySave
  useLayoutEffect(() => {
    updateSession(chatId, pending || saving || keepDraft
      ? { replying: !!pending, saving, firstQuestion, draftTitle }
      : null)
  }, [chatId, pending, saving, keepDraft, firstQuestion, draftTitle, updateSession])

  useEffect(() => { if (active) input.current?.focus() }, [active])
  useLayoutEffect(() => {
    followLatest.current = true
  }, [active, chatId])
  useLayoutEffect(() => {
    const log = transcript.current
    if (active && log && followLatest.current) log.scrollTop = log.scrollHeight
  }, [active, chatId, exchanges, pending])

  const isNewChat = exchanges.length === 0
  const wasNew = useRef(false)
  useLayoutEffect(() => {
    if (active && wasNew.current && !isNewChat && window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) {
      input.current?.form?.animate([
        { transform: 'translateY(-14px)', opacity: 0.6 },
        { transform: 'translateY(0)', opacity: 1 },
      ], { duration: 180, easing: 'ease-out' })
    }
    wasNew.current = active && isNewChat
  }, [active, isNewChat])

  if (!active) return null
  const title = isNewChat ? 'Ask Redstein' : chatTitle ?? exchanges[0].question
  return (
    <main className={isNewChat ? 'chat-screen new-chat-screen' : 'chat-screen'} aria-labelledby="chat-title">
      {isNewChat ? <h1 id="chat-title">{title}</h1> : (
        <header className="conversation-header">
          <h1 id="chat-title" title={title}>{title}</h1>
          {onDelete && !pending && !saving && <ChatActions chat={{ id: chatId, title }} onDelete={onDelete} />}
        </header>
      )}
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
        placeholder={isNewChat ? 'What would you like to work on?' : undefined}
        inputRef={input}
        question={question}
        pending={!!pending}
        historyBusy={historyBusy}
        error={error || historyError}
        selection={selection}
        model={model}
        effort={effort}
        onQuestionChange={changeQuestion}
        onModelChange={value => {
          if (value !== model) setDraftEffort('')
          setDraftModel(value)
        }}
        onEffortChange={value => { setDraftModel(model); setDraftEffort(value) }}
        onSend={() => send(model, effort, () => {
          selection.rememberModel(model, effort)
          setDraftModel(null)
          setDraftEffort('')
        })}
        onStop={() => {
          void stop()
          input.current?.focus()
        }}
        onRetrySave={retrySave}
      />
    </main>
  )
}
