import { useEffect, useState } from 'react'
import type { CodexCliStatus, CodexPlanResult } from '../../bridge/providers'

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
  unauthorized: 'Sign in to ChatGPT with plan access to run this test. A saved API key cannot be used.',
  unverified: 'This test requires the verified Codex CLI bundled with Redstein. Check your installation.',
}

type ConnectionCheck = {
  mode: 'local' | 'plan'
  status: CodexPlanResult['status'] | 'testing'
}

function connectionMessage({ mode, status }: ConnectionCheck) {
  if (mode === 'plan' && status === 'testing') return 'Checking the ChatGPT session for Codex…'
  if (mode === 'plan' && status === 'success') {
    return 'The local Codex App Server started with your ChatGPT session and stopped. The test sent no prompt and did not verify model access.'
  }
  return connectionMessages[status]
}

export function CodexCliRow() {
  const [result, setResult] = useState<CodexCliStatus>()
  const [retry, setRetry] = useState(0)
  const [connection, setConnection] = useState<ConnectionCheck>()
  const testing = connection?.status === 'testing'

  async function testConnection(mode: ConnectionCheck['mode']) {
    setConnection({ mode, status: 'testing' })
    try {
      const { status } = mode === 'plan' ? await window.testCodexPlan() : await window.testCodexConnection()
      setConnection({ mode, status })
    } catch {
      setConnection({ mode, status: 'failed' })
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
          {installed && (
            <p id="codex-test-description">
              Both tests start and stop the local Codex App Server without sending a prompt.
              Only Test with ChatGPT uses your signed-in session.
            </p>
          )}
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
            <>
              <button type="button" aria-describedby="codex-test-description" disabled={testing} onClick={() => testConnection('local')}>
                Test connection
              </button>
              <button type="button" aria-describedby="codex-test-description" disabled={testing} onClick={() => testConnection('plan')}>
                Test with ChatGPT
              </button>
            </>
          )}
        </div>
      </div>
      {connection && (
        <p role={testing || connection.status === 'success' ? 'status' : 'alert'}>{connectionMessage(connection)}</p>
      )}
    </section>
  )
}
