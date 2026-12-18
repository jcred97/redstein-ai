import { useEffect, useRef, useState } from 'react'
import type { SavedAccount, SignInFailure } from '../../bridge/providers'
import { ManageChatGPTUsage } from '../../shared/ui/ManageChatGPTUsage'
import { ChatGPTModelCount } from './ChatGPTModelCount'

const signInMessages: Record<SignInFailure, string> = {
  cancelled: 'Sign-in cancelled. You can close the browser tab.',
  invalid: 'Redstein could not verify your ChatGPT account. Please sign in again.',
  denied: 'Access was declined. You can try again.',
  timeout: 'Sign-in timed out. Close the old browser tab and try again.',
  error: 'Could not complete ChatGPT sign-in. Try again.',
  busy: 'Another sign-in is in progress. Wait for it to finish and try again.',
  'storage-error': 'Redstein could not save your ChatGPT sign-in. Please try again.',
  unavailable: 'Windows credential protection is unavailable. Redstein cannot save your sign-in. Try again later.',
}

export function ChatGPTConnectionCard({ onSessionChange }: { onSessionChange?: () => void }) {
  const [saved, setSaved] = useState<SavedAccount>(null)
  const account = saved && 'planAccess' in saved ? saved : null
  const signedIn = account !== null
  const issue = saved && 'status' in saved ? saved.status : null
  const [loading, setLoading] = useState(true)
  const [disconnecting, setDisconnecting] = useState(false)
  const [pending, setPending] = useState<'start' | 'cancel' | null>(null)
  const [message, setMessage] = useState('')
  const attempt = useRef<symbol | null>(null)
  const previousAccess = useRef<boolean | undefined>(undefined)

  useEffect(() => {
    if (loading) return
    const granted = account?.planAccess === true
    if (previousAccess.current !== undefined && previousAccess.current !== granted) onSessionChange?.()
    previousAccess.current = granted
  }, [loading, account?.planAccess, onSessionChange])

  useEffect(() => {
    if (disconnecting || (!loading && !signedIn)) return
    let active = true
    let checking = false
    let timer: number | undefined

    async function loadAccount() {
      if (!active || checking || attempt.current) return
      checking = true
      try {
        const current = await window.chatGPTSignIn.account()
        if (!active) return
        setSaved(current)
        setMessage('')
      } catch {
        if (active) setMessage(loading
          ? 'Could not check your ChatGPT account. Reopen Settings to try again.'
          : 'Could not check your ChatGPT account. Redstein will try again automatically.')
      } finally {
        checking = false
        if (active && loading) setLoading(false)
      }
    }

    if (loading) {
      void loadAccount()
    } else {
      timer = window.setInterval(loadAccount, 60_000)
      window.addEventListener('focus', loadAccount)
    }
    return () => {
      active = false
      window.clearInterval(timer)
      window.removeEventListener('focus', loadAccount)
    }
  }, [loading, signedIn, disconnecting])

  useEffect(() => {
    return () => {
      if (attempt.current) {
        attempt.current = null
        void window.chatGPTSignIn.cancel().catch(() => {})
      }
    }
  }, [])

  async function disconnect() {
    if (disconnecting || attempt.current) return
    setDisconnecting(true)
    setMessage('')
    try {
      const result = await window.chatGPTSignIn.disconnect()
      if (result.status === 'disconnected') {
        setSaved(null)
        setMessage('ChatGPT disconnected on this PC. Saved chats and your API key are unchanged.')
      } else {
        setMessage('Could not disconnect ChatGPT on this PC. Try again.')
      }
    } catch {
      setMessage('Could not confirm disconnection. Reopen Settings to check your account.')
    } finally {
      setDisconnecting(false)
    }
  }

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
    <section className="provider-row" aria-labelledby="chatgpt-title">
      <div className="provider-row-main">
        <div className="provider-details">
          <h2 id="chatgpt-title">ChatGPT</h2>
          <p id="chatgpt-hint">
            {issue === 'expired' && 'Your ChatGPT session expired. '}
            {issue === 'storage-error' && 'Redstein could not read your saved ChatGPT sign-in. '}
            {issue && 'Sign in again. Redstein will replace the saved session only after verifying your account. '}
            Completed ChatGPT replies are saved on this PC.
          </p>
        </div>
        <span className="provider-status" role="status" data-state={account ? 'signed-in' : pending ? 'connecting' : 'disconnected'}>
          {loading ? 'Checking…' : account ? 'Signed in' : pending === 'cancel' ? 'Cancelling' : pending ? 'Connecting' : 'Disconnected'}
        </span>
        <div className="provider-actions">
          {!account && (
            <>
              <span id="chatgpt-browser" hidden>Sign in through your browser.</span>
              <button type="button" className="provider-save" disabled={loading || !!pending || disconnecting} onClick={() => signIn('start')}
                aria-describedby="chatgpt-browser chatgpt-hint">Sign in</button>
            </>
          )}
          {pending === 'start' && <button type="button" onClick={() => signIn('cancel')}>Cancel</button>}
          {saved && !pending && (
            <button type="button" disabled={disconnecting} onClick={disconnect} aria-describedby="chatgpt-disconnect-hint">
              {disconnecting ? 'Disconnecting…' : 'Disconnect ChatGPT'}
            </button>
          )}
        </div>
      </div>
      {account && (
        <dl className="provider-summary">
          {account.name && <div><dt>Name</dt><dd>{account.name}</dd></div>}
          {account.email && <div><dt>Email</dt><dd>{account.email}</dd></div>}
          {!account.name && !account.email && <div><dt>Account</dt><dd>Verified by OpenAI</dd></div>}
          <div><dt>ChatGPT plan access</dt><dd>{account.planAccess ? 'Granted' : 'Not granted'}</dd></div>
          {account.planAccess && !disconnecting && <ChatGPTModelCount account={account} />}
          {account.planAccess && !disconnecting && (
            <div><dt>Plan usage</dt><dd><ManageChatGPTUsage className="provider-usage" /></dd></div>
          )}
        </dl>
      )}
      {saved && <p id="chatgpt-disconnect-hint">Disconnecting removes only your ChatGPT sign-in on this PC.</p>}
      {message && <p aria-live="polite">{message}</p>}
    </section>
  )
}
