import { useEffect, useState, type FormEvent } from 'react'

type Operation = 'save' | 'disconnect'

export function OpenAIAPICard() {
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
