import { useEffect, useRef } from 'react'
import './ProviderSettings.css'

export function ProviderSettings() {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])

  return (
    <main className="settings-layout" aria-labelledby="providers-title">
      <aside className="settings-context">Settings</aside>
      <section className="provider-settings">
        <h1 id="providers-title" tabIndex={-1} ref={heading}>AI providers</h1>
        <div className="provider-card">
          <dl className="provider-summary">
            <dt>Provider</dt>
            <dd>OpenAI</dd>
          </dl>
          <div className="provider-field">
            <label htmlFor="openai-key">API key</label>
            <input id="openai-key" type="password" autoComplete="off" spellCheck={false}
              aria-describedby="provider-status" />
            <small id="provider-status">Try a sample key. Leaving Settings clears the field.</small>
          </div>
        </div>
      </section>
    </main>
  )
}
