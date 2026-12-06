import React from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

function Desk() {
  const [screen, setScreen] = React.useState<'desk' | 'chat'>('desk')
  const isChat = screen === 'chat'
  const [question, setQuestion] = React.useState('')

  return (
    <>
      <header>
        <span className="monogram" aria-hidden="true">R</span>
        <span className="wordmark">Redstein</span>
        <button
          className="ask-button"
          type="button"
          onClick={() => setScreen(isChat ? 'desk' : 'chat')}
        >
          {isChat ? 'Back to my desk' : 'Ask Redstein'}
        </button>
      </header>
      {isChat ? (
        <main className="chat-screen" aria-labelledby="chat-title">
          <h1 id="chat-title">Ask Redstein</h1>
          <div className="composer">
            <textarea
              aria-label="Message Redstein"
              aria-describedby="draft-status"
              placeholder="Message Redstein…"
              autoFocus
              rows={3}
              value={question}
              onChange={event => setQuestion(event.target.value)}
            />
            <small id="draft-status">Draft only · Chat isn’t connected yet</small>
          </div>
        </main>
      ) : (
        <main><h1>My desk</h1></main>
      )}
    </>
  )
}

createRoot(document.getElementById('root')!).render(<Desk />)
