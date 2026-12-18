import { useEffect, useState } from 'react'
import type { CodexCliStatus, CodexConnectionResult } from '../../bridge/providers'

const labels = {
  available: 'Installed',
  missing: 'Not found',
  timeout: 'Timed out',
  unreadable: 'Version unreadable',
  unavailable: 'Unavailable',
}

const connectionMessages = {
  testing: 'Connecting to the local Codex App Server…',
  success: 'Connection successful. The local Codex App Server has stopped.',
  missing: 'Codex CLI was not found. Select Check again to verify the installation.',
  timeout: 'The local Codex App Server took too long to respond. Try again.',
  failed: 'Could not start the local Codex App Server. Check the installation and try again.',
  invalid: 'The local Codex App Server sent an unexpected response. Check the CLI version.',
  busy: 'A connection test is already running. Try again shortly.',
}

export function CodexCliRow() {
  const [result, setResult] = useState<CodexCliStatus>()
  const [retry, setRetry] = useState(0)
  const [connection, setConnection] = useState<CodexConnectionResult['status'] | 'testing'>()
  const testing = connection === 'testing'

  async function testConnection() {
    setConnection('testing')
    try {
      const { status } = await window.testCodexConnection()
      setConnection(status)
    } catch {
      setConnection('failed')
    }
  }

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
          {installed && <p id="codex-test-description">The test starts and stops the local Codex App Server without signing in or sending a prompt.</p>}
        </div>
        <span className="provider-status" role="status" data-state={installed ? 'connected' : result ? 'disconnected' : 'connecting'}>
          {result ? labels[result.status] : 'Checking…'}
        </span>
        <div className="provider-actions">
          <button type="button" disabled={!result || testing} onClick={() => {
            setConnection(undefined)
            setResult(undefined)
            setRetry(value => value + 1)
          }}>Check again</button>
          {installed && (
            <button type="button" aria-describedby="codex-test-description" disabled={testing} onClick={testConnection}>
              Test connection
            </button>
          )}
        </div>
      </div>
      {connection && (
        <p role={testing || connection === 'success' ? 'status' : 'alert'}>{connectionMessages[connection]}</p>
      )}
    </section>
  )
}
