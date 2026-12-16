import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AnimationPreviews } from './AnimationPreviews'
import type { MotionPreference } from '../hooks/useMotionPreference'
import '@fontsource-variable/geist'
import './ProviderSettings.css'

type ProviderResult = { suffix: string | null } | { error: string }
type Operation = 'save' | 'disconnect'
type ChatGPTAccount = { email: string | null, name: string | null, planAccess: boolean }
type SavedAccount = ChatGPTAccount | { status: 'storage-error' | 'expired' } | null
type SignInResult = { status: 'signed-in', account: ChatGPTAccount } | { status: keyof typeof signInMessages }

declare global {
  interface Window {
    chatGPTSignIn: {
      account(): Promise<SavedAccount>
      start(): Promise<SignInResult>
      cancel(): Promise<void>
    }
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

const signInMessages = {
  cancelled: 'Sign-in cancelled. You can close the browser tab.',
  invalid: 'Redstein could not verify your ChatGPT account. Please sign in again.',
  denied: 'Access was declined. You can try again.',
  timeout: 'Sign-in timed out. Close the old browser tab and try again.',
  error: 'Could not complete ChatGPT sign-in. Try again.',
  busy: 'Another sign-in is in progress. Wait for it to finish and try again.',
  'storage-error': 'Redstein could not save your ChatGPT sign-in. Please try again.',
  unavailable: 'Windows credential protection is unavailable. Redstein cannot save your sign-in. Try again later.',
}

function ChatGPTConnectionCard() {
  const [saved, setSaved] = useState<SavedAccount>(null)
  const account = saved && 'planAccess' in saved ? saved : null
  const issue = saved && 'status' in saved ? saved.status : null
  const [loading, setLoading] = useState(true)
  const [pending, setPending] = useState<'start' | 'cancel' | null>(null)
  const [message, setMessage] = useState('')
  const attempt = useRef<symbol | null>(null)

  useEffect(() => {
    let active = true
    async function loadAccount() {
      try {
        const current = await window.chatGPTSignIn.account()
        if (active) setSaved(current)
      } catch {
        if (active) setMessage('Could not check your ChatGPT account. Reopen Settings to try again.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadAccount()
    return () => {
      active = false
      if (attempt.current) {
        attempt.current = null
        void window.chatGPTSignIn.cancel().catch(() => {})
      }
    }
  }, [])

  async function signIn(action: 'start' | 'cancel') {
    if (action === 'start' && attempt.current) return
    if (action === 'cancel' && !attempt.current) return
    const id = Symbol()
    attempt.current = id
    setPending(action)
    setMessage('')
    try {
      if (action === 'cancel') {
        await window.chatGPTSignIn.cancel()
        if (attempt.current === id) setMessage(signInMessages.cancelled)
      } else {
        const result = await window.chatGPTSignIn.start()
        if (attempt.current !== id) return
        if (result.status === 'signed-in') setSaved(result.account)
        else setMessage(signInMessages[result.status])
      }
    } catch {
      if (attempt.current === id) setMessage(action === 'cancel'
        ? 'Could not confirm cancellation. Close the browser tab.'
        : signInMessages.error)
    } finally {
      if (attempt.current === id) {
        attempt.current = null
        setPending(null)
      }
    }
  }

  return (
    <section className="provider-card" aria-labelledby="chatgpt-title">
      <div className="provider-card-header">
        <h2 id="chatgpt-title">ChatGPT</h2>
        <span className="provider-status" role="status" data-state={account ? 'signed-in' : pending ? 'connecting' : 'disconnected'}>
          {loading ? 'Checking…' : account ? 'Signed in' : pending === 'cancel' ? 'Cancelling' : pending ? 'Connecting' : 'Disconnected'}
        </span>
      </div>
      {account && (
        <dl className="provider-summary">
          {account.name && <div><dt>Name</dt><dd>{account.name}</dd></div>}
          {account.email && <div><dt>Email</dt><dd>{account.email}</dd></div>}
          {!account.name && !account.email && <div><dt>Account</dt><dd>Verified by OpenAI</dd></div>}
          <div><dt>ChatGPT plan access</dt><dd>{account.planAccess ? 'Granted' : 'Not granted'}</dd></div>
        </dl>
      )}
      <p id="chatgpt-hint">
        {account && 'Your sign-in is encrypted on this PC and restored when Redstein restarts. '}
        {!account && !issue && 'Sign in through your browser. Redstein will encrypt your sign-in on this PC. '}
        {issue === 'expired' && 'Your ChatGPT session expired. '}
        {issue === 'storage-error' && 'Redstein could not read your saved ChatGPT sign-in. '}
        {issue && 'Sign in again. Redstein will replace the saved session only after verifying your account. '}
        Chat with your ChatGPT plan is unavailable for now.
      </p>
      {!account && (
        <div className="provider-actions">
          <button type="button" className="provider-save" disabled={loading || !!pending} onClick={() => signIn('start')}
            aria-describedby="chatgpt-hint">Continue with ChatGPT</button>
          {pending === 'start' && <button type="button" onClick={() => signIn('cancel')}>Cancel</button>}
        </div>
      )}
      {message && <p aria-live="polite">{message}</p>}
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
