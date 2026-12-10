import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import Markdown from 'react-markdown'
import { ChatHistory } from './ChatHistory'
import { DeleteChatDialog } from './DeleteChatDialog'
import './ChatScreen.css'

type Exchange = { id: string; question: string; reply: string }
type ChatSummary = { id: string; title: string }
type SavedTurn = Exchange & { chatId: string; completed?: boolean }
type IncomingReply = { id: string; chatId: string; question: string; text: string; shown: number; complete: boolean }
const CHARACTER_DELAY_MS = 6
const statusLabels = {
  thinking: 'Thinking…',
  compacting: 'Compacting conversation…',
  searching: 'Searching the web…',
}
type ReplyStatus = keyof typeof statusLabels

const AssistantReply = memo(function AssistantReply({ text }: { text: string }) {
  return (
    <article className="assistant-reply" aria-label="Redstein’s reply">
      <Markdown skipHtml components={{
        img: ({ alt }) => alt || null,
        a: ({ href, children }) => href && /^https?:\/\//i.test(href)
          ? <a href={href} onClick={event => {
            event.preventDefault()
            void window.openChatSource(href)
          }}>{children}</a>
          : <>{children}</>
      }}>{text}</Markdown>
    </article>
  )
})

declare global {
  interface Window {
    desktopChats: {
      list(): Promise<{ chats: ChatSummary[] } | { error: string }>
      load(chatId: string): Promise<{ exchanges: Exchange[] } | { error: string }>
      delete(chatId: string): Promise<{ deleted: boolean } | { error: string }>
      save(chatId: string, requestId: string, question: string, reply: string): Promise<{ title: string; needs_title: boolean } | { error: string }>
      generateTitle(chatId: string, turnId: string): Promise<{ title: string } | { error: string }>
    }
    askRedstein(question: string, chatId: string, requestId: string): Promise<{ reply: string } | { error: string }>
    openChatSource(href: string): Promise<boolean>
    onRedsteinUpdate(callback: (requestId: string, update: { delta: string } | { status: ReplyStatus }) => void): () => void
    stopRedstein(requestId: string): Promise<void>
  }
}

export function ChatScreen({ active }: { active: boolean }) {
  const [question, setQuestion] = useState('')
  const [pending, setPending] = useState('')
  const [replyStatus, setReplyStatus] = useState<ReplyStatus>('thinking')
  const [error, setError] = useState('')
  const [exchanges, setExchanges] = useState<Exchange[]>([])
  const [chatId, setChatId] = useState<string>(() => crypto.randomUUID())
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [historyBusy, setHistoryBusy] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [unsavedTurn, setUnsavedTurn] = useState<SavedTurn | null>(null)
  const hasDraft = Boolean(question.trim())
  const input = useRef<HTMLTextAreaElement>(null)
  const incoming = useRef<IncomingReply | null>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const followLatest = useRef(true)
  const historyRevision = useRef(0)
  const deletedChats = useRef(new Set<string>())
  const titleRequests = useRef(new Set<string>())
  const checkpoint = useRef<Promise<void> | null>(null)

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
        if (!cancelled) setError(failure instanceof Error ? failure.message : 'Could not load recent chats.')
      }
    }
    void refreshHistory()
    return () => { cancelled = true }
  }, [active])

  const saveTurn = useCallback(async (turn: SavedTurn) => {
    const revision = historyRevision.current
    const result = await window.desktopChats.save(turn.chatId, turn.id, turn.question, turn.reply)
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

  function newChat() {
    if (incoming.current || historyBusy || unsavedTurn) return
    setChatId(crypto.randomUUID())
    setExchanges([])
    setQuestion('')
    setError('')
    input.current?.focus()
  }

  async function deleteChat(id: string) {
    if (incoming.current || historyBusy || unsavedTurn) return
    setDeleteError('')
    setHistoryBusy(true)
    try {
      const result = await window.desktopChats.delete(id)
      if ('error' in result) throw new Error(result.error)
      if (!result.deleted) throw new Error('Could not delete this chat. Try again.')
      setDeleteId(null)
      historyRevision.current++
      deletedChats.current.add(id)
      setChats(current => current.filter(item => item.id !== id))
      if (id === chatId) newChat()
      requestAnimationFrame(() => input.current?.focus())
    } catch (failure) {
      setDeleteError(failure instanceof Error ? failure.message : 'Could not delete this chat.')
    } finally {
      setHistoryBusy(false)
    }
  }

  async function openChat(id: string) {
    if (id === chatId || incoming.current || historyBusy || unsavedTurn) return
    setHistoryBusy(true)
    setError('')
    try {
      const result = await window.desktopChats.load(id)
      if ('error' in result) throw new Error(result.error)
      setChatId(id)
      setExchanges(result.exchanges)
      setQuestion('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not open this chat.')
    } finally {
      setHistoryBusy(false)
      input.current?.focus()
    }
  }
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
        void saveVisibleReply({ id: reply.id, chatId: reply.chatId, question: reply.question, reply: reply.text, completed: true })
      } else if (reply.shown > savedLength && !checkpoint.current && Date.now() >= nextCheckpoint) {
        const length = reply.shown
        nextCheckpoint = Date.now() + 1500
        checkpoint.current = window.desktopChats.save(reply.chatId, reply.id, reply.question, reply.text.slice(0, length))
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
    if (!submitted || incoming.current || historyBusy || unsavedTurn) return
    const requestId = crypto.randomUUID()
    const reply: IncomingReply = { id: requestId, chatId, question: submitted, text: '', shown: 0, complete: false }
    incoming.current = reply
    setQuestion('')
    setPending(requestId)
    setReplyStatus('thinking')
    setExchanges(previous => [...previous, { id: requestId, question: submitted, reply: '' }])
    setError('')
    setHistoryBusy(true)
    try {
      await saveTurn({ chatId, id: requestId, question: submitted, reply: '' })
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save this question.')
      setExchanges(current => current.filter(exchange => exchange.id !== requestId))
      incoming.current = null
      setPending('')
      setQuestion(submitted)
      return
    } finally {
      setHistoryBusy(false)
    }
    try {
      const result = await window.askRedstein(submitted, chatId, requestId)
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
      setQuestion(submitted)
      setError(failure instanceof Error ? failure.message : 'Could not send the question. Try again.')
      if (reply.shown) await saveVisibleReply({ chatId, id: requestId, question: submitted, reply: reply.text.slice(0, reply.shown) })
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
        await saveVisibleReply({ chatId: reply.chatId, id: reply.id, question: reply.question, reply: reply.text.slice(0, reply.shown) })
      } else {
        setHistoryBusy(false)
      }
    }
  }

  if (!active) return null
  const isNewChat = exchanges.length === 0
  const activeChat = chats.find(chat => chat.id === chatId)
  const chatToDelete = deleteId && chats.find(chat => chat.id === deleteId)
  const title = isNewChat ? 'Ask Redstein' : activeChat?.title ?? exchanges[0].question
  const recents = pending && !activeChat ? [{ id: chatId, title }, ...chats] : chats
  return (
    <div className="chat-layout">
      <ChatHistory chats={recents} selectedId={isNewChat ? null : chatId} replying={!!pending} onNew={newChat} onOpen={openChat}
        onDelete={setDeleteId} disabled={!!pending || historyBusy || !!unsavedTurn} />
      {chatToDelete && <DeleteChatDialog title={chatToDelete.title} busy={historyBusy} error={deleteError}
        onCancel={() => { setDeleteId(null); setDeleteError('') }} onConfirm={() => deleteChat(chatToDelete.id)} />}
      <main className={isNewChat ? 'chat-screen new-chat-screen' : 'chat-screen'} aria-labelledby="chat-title">
        <h1 id="chat-title" title={isNewChat ? undefined : title}>{title}</h1>
        <div hidden={isNewChat} className="transcript" role="log" aria-label="Conversation" aria-busy={!!pending} ref={transcript}
          onScroll={event => {
            const log = event.currentTarget
            followLatest.current = log.scrollHeight - log.clientHeight - log.scrollTop <= 2
          }}>
          {exchanges.map(exchange => (
            <div key={exchange.id}>
              <article className="user-message" aria-label="Your message">{exchange.question}</article>
              {pending === exchange.id && !exchange.reply
                ? <p className="thinking">{statusLabels[replyStatus]}</p>
                : exchange.reply && <AssistantReply text={exchange.reply} />}
            </div>
          ))}
        </div>
        <form className="composer" onSubmit={send}>
          <textarea
            aria-label="Message Redstein"
            placeholder="Message Redstein…"
            ref={input}
            readOnly={!!pending || historyBusy}
            rows={1}
            value={question}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
              event.preventDefault()
              if (!event.repeat && hasDraft && !pending) event.currentTarget.form?.requestSubmit()
            }}
            onChange={event => { setQuestion(event.target.value); setError('') }}
          />
          {error && <small role="alert">{error}</small>}
          {unsavedTurn && <button type="button" disabled={historyBusy} onClick={() => {
            setError('')
            void saveVisibleReply(unsavedTurn)
          }}>Retry saving reply</button>}
          <div className="composer-actions">
            {pending ? (
              <button type="button" aria-label="Stop response" title="Stop response" disabled={historyBusy} onClick={stop}>
                <span className="stop-icon" aria-hidden="true" />
              </button>
            ) : (
              <button type="submit" aria-label="Send message" title="Send message" disabled={!hasDraft || historyBusy || !!unsavedTurn}>
                {hasDraft ? '↑' : (
                  <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
                    <path d="M4 8v4 M8 3v14 M12 6v8 M16 7v6"
                      fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                )}
              </button>
            )}
          </div>
        </form>
      </main>
    </div>
  )
}
