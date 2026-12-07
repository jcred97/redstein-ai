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

function NavButton({ screen, current, onClick }: {
  screen: 'desk' | 'chat'
  current?: boolean
  onClick: () => void
}) {
  const label = screen === 'desk' ? 'My desk' : 'Ask Redstein'
  return (
    <button type="button" className="nav-button" aria-label={label} title={label}
      aria-current={current ? 'page' : undefined} onClick={onClick}>
      <span aria-hidden="true">{screen === 'desk' ? '\uE80F' : '\uE8BD'}</span>
      <span className="nav-hint" aria-hidden="true">{label}</span>
    </button>
  )
}

function Desk() {
  const [screen, setScreen] = React.useState<'desk' | 'chat' | 'settings'>('desk')
  const isChat = screen === 'chat'
  const [question, setQuestion] = React.useState('')

  return (
    <>
      <header>
        <span className="monogram" aria-hidden="true">R</span>
        <span className="wordmark">Redstein</span>
      </header>
      <nav className="rail" aria-label="Main navigation">
        <NavButton screen="desk" current={screen === 'desk'} onClick={() => setScreen('desk')} />
        <NavButton screen="chat" current={isChat} onClick={() => setScreen('chat')} />
        <ProfileMenu onSettings={() => setScreen('settings')} />
      </nav>
      <div className="workspace">
        {screen === 'settings' ? <ProviderSettings /> : isChat ? (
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
      </div>
    </>
  )
}

createRoot(document.getElementById('root')!).render(<Desk />)
