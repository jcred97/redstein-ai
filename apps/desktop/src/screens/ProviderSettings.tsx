import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AnimationPreviews } from './AnimationPreviews'
import type { MotionPreference } from '../hooks/useMotionPreference'
import '@fontsource-variable/geist'
import './ProviderSettings.css'

type ProviderResult = { suffix: string | null } | { error: string }
type Operation = 'save' | 'disconnect'

declare global {
  interface Window {
    openAISettings: {
      status(): Promise<ProviderResult>
      testAndSave(key: string): Promise<ProviderResult>
      disconnect(): Promise<ProviderResult>
    }
  }
}

const sections = ['Profile', 'AI providers', 'Appearance'] as const

type SettingsProps = {
  motion: MotionPreference
  animationsEnabled: boolean
  onMotionChange: (value: MotionPreference) => void
}

export function ProviderSettings({ motion, onMotionChange, animationsEnabled }: SettingsProps) {
  const [section, setSection] = useState<typeof sections[number]>('AI providers')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [section])

  return (
    <main className="settings-layout" aria-labelledby="settings-title">
      <nav className="settings-sections" aria-label="Settings sections">
        {sections.map(item => (
          <button key={item} type="button" aria-current={section === item ? 'page' : undefined}
            onClick={() => setSection(item)}>{item}</button>
        ))}
      </nav>
      <section className="provider-settings">
        <h1 id="settings-title" tabIndex={-1} ref={heading}>{section}</h1>
        {section === 'AI providers' && (
          <>
            <ChatGPTConnectionCard />
            <OpenAIAPICard />
          </>
        )}
        {section === 'Profile' && (
          <div className="provider-card">
            <dl className="provider-summary"><div><dt>Name</dt><dd>John Carlo Red</dd></div></dl>
          </div>
        )}
        {section === 'Appearance' && (
          <div className="provider-card">
            <div>
              <label>Animations
                <select value={motion} aria-describedby="motion-hint"
                  onChange={event => onMotionChange(event.target.value as MotionPreference)}>
                  <option value="enabled">Enabled</option>
                  <option value="system">System default</option>
                  <option value="disabled">Disabled</option>
                </select>
              </label>
              <small id="motion-hint">System default follows the Windows animation setting. Changes apply immediately in Redstein.</small>
            </div>
            <AnimationPreviews enabled={animationsEnabled} />
          </div>
        )}
      </section>
    </main>
  )
}

const chatGPTPreviews = [
  {
    id: 'disconnected', label: 'Disconnected', action: 'Sign in with ChatGPT',
    message: 'Use your ChatGPT account with Ask Redstein.',
  },
  {
    id: 'connecting', label: 'Connecting', action: 'Cancel',
    message: 'Waiting for you to finish signing in through your browser.',
  },
  {
    id: 'signed-in', label: 'Signed in', action: 'Allow plan access',
    message: 'Plan permission required. Allow Redstein to use your ChatGPT plan to start chatting.',
  },
  {
    id: 'ready', label: 'Ready', action: 'Disconnect',
    message: 'Redstein has permission to use your ChatGPT plan.',
  },
  {
    id: 'error', label: 'Error', action: 'Try again',
    message: 'Sign-in timed out. Try signing in again.',
  },
]

function ChatGPTConnectionCard() {
  const [preview, setPreview] = useState(chatGPTPreviews[0])
  const showAccount = preview.id === 'signed-in' || preview.id === 'ready'

  return (
    <section className="provider-card" aria-labelledby="chatgpt-title">
      <div className="provider-card-header">
        <div className="chatgpt-title">
          <h2 id="chatgpt-title">ChatGPT</h2>
          <span>Sample data</span>
        </div>
        <span className="provider-status" role="status" data-state={preview.id}>{preview.label}</span>
      </div>
      {showAccount && (
        <dl className="provider-summary">
          <div><dt>Account</dt><dd>alex@example.com</dd></div>
        </dl>
      )}
      <p>{preview.message}</p>
      <div className="provider-actions">
        <button type="button" disabled aria-describedby="chatgpt-hint">{preview.action}</button>
      </div>
      <div className="chatgpt-preview">
        <label>Preview state
          <select value={preview.id} aria-describedby="chatgpt-hint"
            onChange={event => setPreview(chatGPTPreviews[event.target.selectedIndex])}>
            {chatGPTPreviews.map(state => (
              <option key={state.id} value={state.id}>{state.label}</option>
            ))}
          </select>
        </label>
        <small id="chatgpt-hint">Preview only. No account is connected or changed here.</small>
      </div>
    </section>
  )
}

function OpenAIAPICard() {
  const [loading, setLoading] = useState(true)
  const [suffix, setSuffix] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)
  const [provider, setProvider] = useState('')
  const [key, setKey] = useState('')
  const [pending, setPending] = useState<Operation | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    let active = true
    window.openAISettings.status().then(result => {
      if (!active) return
      if ('error' in result) setError(result.error)
      else setSuffix(result.suffix)
    }).catch(() => {
      if (active) setError('Could not load provider settings.')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [])

  function editKey(open: boolean) {
    setEditing(open)
    setProvider(open ? 'openai' : '')
    setKey('')
    setError('')
    setNotice('')
  }

  async function update(operation: Operation) {
    if (pending) return
    setError('')
    setNotice('')
    setPending(operation)
    try {
      const result = operation === 'save'
        ? await window.openAISettings.testAndSave(key.trim())
        : await window.openAISettings.disconnect()
      if ('error' in result) {
        setError(result.error)
        return
      }
      setSuffix(result.suffix)
      editKey(false)
      setNotice(operation === 'save' ? 'OpenAI connected.' : 'Provider disconnected.')
    } catch {
      setError('Could not update provider settings. Try again.')
    } finally {
      setPending(null)
    }
  }

  function save(event: FormEvent) {
    event.preventDefault()
    if (provider && key.trim()) void update('save')
  }

  return (
    <section className="provider-card" aria-labelledby="openai-api-title">
      <h2 id="openai-api-title">OpenAI API</h2>
      <p>Connect using your OpenAI API key. Your key is stored encrypted on this PC.</p>
      {loading ? <p role="status">Loading provider…</p> : suffix && !editing ? (
        <>
          <dl className="provider-summary">
            <div><dt>Provider</dt><dd>OpenAI</dd></div>
            <div><dt>API key</dt><dd className="key-suffix">••••{suffix}</dd></div>
          </dl>
          <div className="provider-actions">
            <button type="button" disabled={!!pending} onClick={() => editKey(true)}>Replace key</button>
            <button type="button" disabled={!!pending} onClick={() => void update('disconnect')}>
              {pending === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}
            </button>
          </div>
        </>
      ) : (
        <form onSubmit={save}>
          <fieldset disabled={!!pending}>
            <label>Provider
              <select value={provider} onChange={event => setProvider(event.target.value)} required>
                <option value="" disabled>Choose a provider</option>
                <option value="openai">OpenAI</option>
              </select>
            </label>
            {provider && (
              <div>
                <label>API key
                  <input type="password" autoComplete="off" spellCheck={false} value={key}
                    maxLength={1024} onChange={event => setKey(event.target.value)}
                    aria-describedby="key-hint" required />
                </label>
                <small id="key-hint">Testing checks access to OpenAI’s model list.</small>
              </div>
            )}
            <div className="provider-actions">
              <button type="submit" className="provider-save" disabled={!provider || !key.trim()}>
                {pending === 'save' ? 'Testing…' : 'Test & Save'}
              </button>
              {editing && <button type="button" onClick={() => editKey(false)}>Cancel</button>}
            </div>
          </fieldset>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
  )
}
