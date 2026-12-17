import { useEffect, useState, type FormEvent } from 'react'

type Operation = 'save' | 'disconnect'

export function OpenAIAPICard() {
  const [loading, setLoading] = useState(true)
  const [suffix, setSuffix] = useState<string | null>(null)
  const [panel, setPanel] = useState<'manage' | 'edit' | null>(null)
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

  function showPanel(next: 'manage' | 'edit' | null) {
    setPanel(next)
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
      showPanel(null)
      setNotice(operation === 'save' ? 'API key saved.' : 'API key disconnected.')
    } catch {
      setError('Could not update provider settings. Try again.')
    } finally {
      setPending(null)
    }
  }

  function save(event: FormEvent) {
    event.preventDefault()
    if (key.trim()) void update('save')
  }

  return (
    <section className="provider-row" aria-labelledby="openai-api-title">
      <div className="provider-row-main">
        <div className="provider-details">
          <h2 id="openai-api-title">API key</h2>
          {suffix && <p className="key-suffix">••••{suffix}</p>}
        </div>
        <span className="provider-status" role="status" data-state={suffix ? 'signed-in' : 'disconnected'}>
          {loading ? 'Checking…' : suffix ? 'Saved' : 'Disconnected'}
        </span>
        <div className="provider-actions">
          {suffix ? (
            <button type="button" disabled={!!pending} aria-expanded={panel !== null}
              onClick={() => showPanel(panel ? null : 'manage')}>
              Manage
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
                <path d="m3 6 5 5 5-5" strokeWidth="1.5" />
              </svg>
            </button>
          ) : (
            <button type="button" disabled={loading || panel === 'edit'} onClick={() => showPanel('edit')}>Add key</button>
          )}
        </div>
      </div>
      {panel === 'manage' && (
        <div className="provider-actions">
          <button type="button" disabled={!!pending} onClick={() => showPanel('edit')}>Replace key</button>
          <button type="button" disabled={!!pending} onClick={() => void update('disconnect')}>
            {pending === 'disconnect' ? 'Disconnecting…' : 'Disconnect'}
          </button>
        </div>
      )}
      {panel === 'edit' && (
        <form onSubmit={save}>
          <fieldset disabled={!!pending}>
            <label>API key
              <input type="password" autoComplete="off" spellCheck={false} value={key} autoFocus
                maxLength={1024} onChange={event => setKey(event.target.value)}
                aria-describedby="key-hint" required />
            </label>
            <small id="key-hint">Testing checks access to OpenAI’s model list.</small>
            <div className="provider-actions">
              <button type="submit" className="provider-save" disabled={!key.trim()}>
                {pending === 'save' ? 'Testing…' : 'Test & Save'}
              </button>
              <button type="button" onClick={() => showPanel(null)}>Cancel</button>
            </div>
          </fieldset>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
    </section>
  )
}
