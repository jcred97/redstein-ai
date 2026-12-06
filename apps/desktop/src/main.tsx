import React from 'react'
import { createRoot } from 'react-dom/client'
import './style.css'

function ProfileMenu({ onSettings }: { onSettings: () => void }) {
  const dropdown = React.useRef<HTMLDivElement>(null)

  return (
    <>
      <button className="profile-button" type="button" popoverTarget="profile-menu" aria-label="JR profile and settings">
        JR
      </button>
      <div className="profile-menu" id="profile-menu" popover="auto" ref={dropdown}>
        <strong>John Carlo Red</strong>
        <button type="button" onClick={() => {
          dropdown.current?.hidePopover()
          onSettings()
        }}>Settings</button>
      </div>
    </>
  )
}

function ProviderSettings() {
  const heading = React.useRef<HTMLHeadingElement>(null)
  React.useEffect(() => { heading.current?.focus() }, [])

  return (
    <main aria-labelledby="settings-title">
      <h1 id="settings-title" tabIndex={-1} ref={heading}>Settings</h1>
      <section className="provider-settings" aria-labelledby="providers-title">
        <h2 id="providers-title">AI providers</h2>
        <div className="provider-card">
          <h3>OpenAI</h3>
          <label htmlFor="openai-key">API key</label>
          <input id="openai-key" type="password" disabled aria-describedby="provider-status" />
          <small id="provider-status">Preview · API key setup is coming later.</small>
        </div>
      </section>
    </main>
  )
}

function Desk() {
  const [screen, setScreen] = React.useState<'desk' | 'chat'>('desk')
  const [inSettings, setInSettings] = React.useState(false)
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
          onClick={() => {
            if (inSettings) setInSettings(false)
            else setScreen(isChat ? 'desk' : 'chat')
          }}
        >
          {inSettings ? (isChat ? 'Back to chat' : 'Back to my desk') : (isChat ? 'Back to my desk' : 'Ask Redstein')}
        </button>
        <ProfileMenu onSettings={() => setInSettings(true)} />
      </header>
      {inSettings ? <ProviderSettings /> : isChat ? (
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
