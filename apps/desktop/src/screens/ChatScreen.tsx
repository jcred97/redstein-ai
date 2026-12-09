import { useEffect, useRef, useState, type FormEvent } from 'react'
import './ChatScreen.css'

type Exchange = { id: string; question: string; reply: string }
type IncomingReply = { id: string; text: string; shown: number; complete: boolean }
const CHARACTER_DELAY_MS = 12

declare global {
  interface Window {
    askRedstein(question: string, requestId: string): Promise<{ reply: string } | { error: string }>
    onRedsteinDelta(callback: (requestId: string, delta: string) => void): () => void
    stopRedstein(requestId: string): Promise<void>
  }
}

export function ChatScreen({ active }: { active: boolean }) {
  const [question, setQuestion] = useState('')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [exchanges, setExchanges] = useState<Exchange[]>([])
  const hasDraft = Boolean(question.trim())
  const input = useRef<HTMLTextAreaElement>(null)
  const incoming = useRef<IncomingReply | null>(null)
  const transcript = useRef<HTMLDivElement>(null)
  useEffect(() => window.onRedsteinDelta((requestId, delta) => {
    const reply = incoming.current
    if (reply?.id === requestId && !reply.complete) reply.text += delta
  }), [])
  useEffect(() => {
    if (!pending) return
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
      }
    }, CHARACTER_DELAY_MS)
    return () => window.clearInterval(timer)
  }, [pending])
  useEffect(() => { if (active) input.current?.focus() }, [active])
  useEffect(() => {
    const log = transcript.current
    if (active && log) log.scrollTop = log.scrollHeight
  }, [active, exchanges, pending])

  async function send(event: FormEvent) {
    event.preventDefault()
    const submitted = question.trim()
    if (!submitted || incoming.current) return
    const requestId = crypto.randomUUID()
    const reply: IncomingReply = { id: requestId, text: '', shown: 0, complete: false }
    incoming.current = reply
    setQuestion('')
    setPending(requestId)
    setExchanges(previous => [...previous, { id: requestId, question: submitted, reply: '' }])
    setError('')
    try {
      const result = await window.askRedstein(submitted, requestId)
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
    }
  }

  async function stop(event: FormEvent) {
    event.preventDefault()
    const reply = incoming.current
    if (!reply) return
    incoming.current = null
    setPending('')
    input.current?.focus()
    try {
      if (!reply.complete) await window.stopRedstein(reply.id)
    } catch {
      if (!incoming.current) setError('The cancellation could not be confirmed.')
    }
  }

  if (!active) return null
  return (
    <main className="chat-screen" aria-labelledby="chat-title">
      <h1 id="chat-title">Ask Redstein</h1>
      <div className="transcript" role="log" aria-label="Conversation" aria-busy={!!pending} ref={transcript}>
        {exchanges.map(exchange => (
          <div key={exchange.id}>
            <article className="user-message" aria-label="Your message">{exchange.question}</article>
            {pending === exchange.id && !exchange.reply
              ? <p className="thinking">Thinking…</p>
              : exchange.reply && (
                <article aria-label="Redstein’s reply">
                  {exchange.reply.split(/\r?\n(?:[ \t]*\r?\n)+/).map((paragraph, index) => (
                    <p className="reply-paragraph" key={index}>{paragraph}</p>
                  ))}
                </article>
              )}
          </div>
        ))}
      </div>
      <form className="composer" onSubmit={send}>
        <textarea
          aria-label="Message Redstein"
          placeholder="Message Redstein…"
          ref={input}
          readOnly={!!pending}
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
        <div className="composer-actions">
          {pending ? (
            <button type="button" aria-label="Stop response" title="Stop response" onClick={stop}>
              <span className="stop-icon" aria-hidden="true" />
            </button>
          ) : (
            <button type="submit" aria-label="Send message" title="Send message" disabled={!hasDraft}>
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
  )
}
