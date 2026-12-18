import { useEffect, useState } from 'react'
import type { CodexCliStatus } from '../../bridge/providers'

const labels = {
  available: 'Installed',
  missing: 'Not found',
  timeout: 'Timed out',
  unreadable: 'Version unreadable',
  unavailable: 'Unavailable',
}

export function CodexCliRow() {
  const [result, setResult] = useState<CodexCliStatus>()
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    let active = true
    async function check() {
      try {
        const status = await window.detectCodexCli()
        if (active) setResult(status)
      } catch {
        if (active) setResult({ status: 'unavailable' })
      }
    }
    void check()
    return () => { active = false }
  }, [retry])

  const installed = result?.status === 'available'
  return (
    <section className="provider-row" aria-labelledby="codex-cli-title">
      <div className="provider-row-main">
        <div className="provider-details">
          <h2 id="codex-cli-title">Codex CLI</h2>
          <p>{installed ? `Version ${result.version}` : 'Checks the local version without starting a task.'}</p>
        </div>
        <span className="provider-status" role="status" data-state={installed ? 'connected' : result ? 'disconnected' : 'connecting'}>
          {result ? labels[result.status] : 'Checking…'}
        </span>
        <div className="provider-actions">
          <button type="button" disabled={!result} onClick={() => {
            setResult(undefined)
            setRetry(value => value + 1)
          }}>Check again</button>
        </div>
      </div>
    </section>
  )
}
