import { useEffect, useRef, useState, type FormEvent } from 'react'
import './ChatScreen.css'

type Exchange = { question: string; reply: string }

declare global {
  interface Window {
    askRedstein(question: string, requestId: string): Promise<{ reply: string } | { error: string }>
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
  const latestRequest = useRef<string | null>(null)
  const transcript = useRef<HTMLDivElement>(null)
  useEffect(() => { if (active) input.current?.focus() }, [active])
  useEffect(() => {
    const log = transcript.current
    if (active && log) log.scrollTop = log.scrollHeight
  }, [active, exchanges, pending])

  async function send(event: FormEvent) {
    event.preventDefault()
    const submitted = question.trim()
    if (!submitted || pending) return
    const requestId = crypto.randomUUID()
    latestRequest.current = requestId
    setPending(submitted)
    setError('')
    try {
      const result = await window.askRedstein(submitted, requestId)
      if (latestRequest.current !== requestId) return
      if ('error' in result) {
        setError(result.error)
      } else {
        setExchanges(previous => [...previous, { question: submitted, reply: result.reply }])
        setQuestion('')
      }
    } catch {
      if (latestRequest.current === requestId) setError('Could not send the question. Try again.')
    } finally {
      if (latestRequest.current === requestId) setPending('')
    }
  }

  async function stop(event: FormEvent) {
    event.preventDefault()
    const requestId = latestRequest.current
    if (!pending || !requestId) return
    const cancellationId = `stop-${requestId}`
    latestRequest.current = cancellationId
    setPending('')
    input.current?.focus()
    try {
      await window.stopRedstein(requestId)
    } catch {
      if (latestRequest.current === cancellationId) setError('The cancellation could not be confirmed.')
    }
  }

  if (!active) return null
  return (
    <main className="chat-screen" aria-labelledby="chat-title">
      <h1 id="chat-title">Ask Redstein</h1>
      <div className="transcript" role="log" aria-label="Conversation" ref={transcript}>
        {exchanges.map((exchange, index) => (
          <div key={index}>
            <article className="user-message" aria-label="Your message">{exchange.question}</article>
            <article aria-label="Redstein’s reply">{exchange.reply}</article>
          </div>
        ))}
        {pending && (
          <div>
            <article className="user-message" aria-label="Your message">{pending}</article>
            <p className="thinking">Thinking…</p>
          </div>
        )}
      </div>
      <form className="composer" onSubmit={send}>
        <textarea
          aria-label="Message Redstein"
          placeholder="Message Redstein…"
          ref={input}
          readOnly={!!pending}
          rows={1}
          value={question}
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
