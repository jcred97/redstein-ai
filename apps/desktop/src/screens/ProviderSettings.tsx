import { useEffect, useRef } from 'react'
import './ProviderSettings.css'

export function ProviderSettings() {
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [])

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
