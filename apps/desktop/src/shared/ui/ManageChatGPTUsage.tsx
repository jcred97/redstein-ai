import { useState } from 'react'

export function ManageChatGPTUsage({ className }: { className?: string }) {
  const [status, setStatus] = useState<'idle' | 'opening' | 'failed'>('idle')

  async function openUsage() {
    setStatus('opening')
    try {
      setStatus(await window.openChatGPTUsage() ? 'idle' : 'failed')
    } catch {
      setStatus('failed')
    }
  }

  return (
    <>
      <button type="button" className={className} disabled={status === 'opening'} onClick={openUsage}
        title="Open ChatGPT usage settings in your browser">Manage usage</button>
      {status === 'failed' && <span role="alert"> Could not open ChatGPT usage settings. Try again.</span>}
    </>
  )
}
