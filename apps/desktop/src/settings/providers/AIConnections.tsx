import { useCallback, useState } from 'react'
import { ProviderStrip, type Provider } from '../../shared/ui/ProviderStrip'
import { ChatGPTConnectionCard } from './ChatGPTConnectionCard'
import { CodexCliRow } from './CodexCliRow'
import { LocalModelLibraryCard } from './LocalModelLibraryCard'
import { OllamaConnectionCard } from './OllamaConnectionCard'
import { OpenAIAPICard } from './OpenAIAPICard'
import './AIConnections.css'

export function AIConnections() {
  const [provider, setProvider] = useState<Provider>('OpenAI')
  const [catalogRevision, setCatalogRevision] = useState(0)
  const resetCatalog = useCallback(() => setCatalogRevision(value => value + 1), [])

  return (
    <div className="ai-connections">
      <ProviderStrip variant="connections" selected={provider} onSelect={setProvider} />
      {provider === 'Local' ? (
        <>
          {window.localModelLibrary && <LocalModelLibraryCard library={window.localModelLibrary} />}
          <OllamaConnectionCard />
        </>
      ) : provider === 'OpenAI' ? (
        <>
          <div className="provider-card connection-rows">
            <ChatGPTConnectionCard onSessionChange={resetCatalog} />
            <OpenAIAPICard />
            <CodexCliRow catalogRevision={catalogRevision} />
          </div>
          <p className="connection-note">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
              <rect x="2.5" y="7" width="11" height="8" rx="1.5" />
              <path d="M5 7V4.5a3 3 0 0 1 6 0V7M8 10v2" />
            </svg>
            Your sign-in and API key are encrypted on this PC.
          </p>
        </>
      ) : (
        <div className="provider-card">
          <h2>{provider}</h2>
          <p>Preview only. Connections to {provider} aren’t available yet.</p>
        </div>
      )}
    </div>
  )
}
