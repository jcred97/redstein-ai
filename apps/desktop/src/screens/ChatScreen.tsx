import { useEffect, useRef, useState, type FormEvent } from 'react'
import './ChatScreen.css'

type Exchange = { question: string; reply: string }

declare global {
  interface Window {
    askRedstein(question: string): Promise<{ reply: string } | { error: string }>
  }
}

export function ChatScreen({ active }: { active: boolean }) {
  const [question, setQuestion] = useState('')
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [exchanges, setExchanges] = useState<Exchange[]>([])
  const input = useRef<HTMLTextAreaElement>(null)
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
    setPending(submitted)
    setError('')
    try {
      const result = await window.askRedstein(submitted)
      if ('error' in result) {
        setError(result.error)
      } else {
        setExchanges(previous => [...previous, { question: submitted, reply: result.reply }])
        setQuestion('')
      }
    } catch {
      setError('Could not send the question. Try again.')
    } finally {
      setPending('')
    }
  }

  if (!active) return null
  return (
    <main className="chat-screen" aria-labelledby="chat-title">
      <h1 id="chat-title">Ask Redstein</h1>
      <div className="transcript" role="log" aria-label="Conversation" ref={transcript}>
        {exchanges.map((exchange, index) => (
          <div key={index}>
            <p><strong>You</strong>{exchange.question}</p>
            <p><strong>Redstein</strong>{exchange.reply}</p>
          </div>
        ))}
        {pending && <p><strong>You</strong>{pending}</p>}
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
          <small role="status">{pending && 'Waiting for Redstein…'}</small>
          <button type="submit" disabled={!!pending || !question.trim()}>Send</button>
        </div>
      </form>
    </main>
  )
}
