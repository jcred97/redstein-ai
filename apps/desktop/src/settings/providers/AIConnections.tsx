import { useCallback, useState } from 'react'
import { ProviderStrip, type Provider } from '../../shared/ui/ProviderStrip'
import { ChatGPTConnectionCard } from './ChatGPTConnectionCard'
import { ChatModelManager } from './ChatModelManager'
import { CodexCliRow } from './CodexCliRow'
import { LocalImagesCard } from './LocalImagesCard'
import { LocalModelLibraryCard } from './LocalModelLibraryCard'
import { OpenAIAPICard } from './OpenAIAPICard'
import './AIConnections.css'

function LocalSettings() {
  const [images, setImages] = useState(false)
  return (
    <>
      <div className="local-settings-switch" role="group" aria-label="Local settings">
        <button type="button" aria-pressed={!images} onClick={() => setImages(false)}>Chat models</button>
        <button type="button" aria-pressed={images} onClick={() => setImages(true)}>Image tools</button>
      </div>
      {images ? window.localImages && <LocalImagesCard images={window.localImages} /> : (
        <>
          {window.chatModelManager && <ChatModelManager manager={window.chatModelManager} />}
          {window.localModelLibrary && <LocalModelLibraryCard library={window.localModelLibrary} />}
        </>
      )}
    </>
  )
}

export function AIConnections() {
  const [provider, setProvider] = useState<Provider>('OpenAI')
  const [catalogRevision, setCatalogRevision] = useState(0)
  const resetCatalog = useCallback(() => setCatalogRevision(value => value + 1), [])

  return (
    <div className="ai-connections">
      <ProviderStrip variant="connections" selected={provider} onSelect={setProvider} />
      {provider === 'Local' ? <LocalSettings /> : (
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
      )}
    </div>
  )
}
