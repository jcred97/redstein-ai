import './ProviderStrip.css'

const providers = ['OpenAI', 'Anthropic', 'Google'] as const
export type Provider = typeof providers[number]

export const previewModels = {
  Anthropic: ['Claude Sonnet', 'Claude Opus', 'Claude Haiku'],
  Google: ['Gemini Flash', 'Gemini Pro'],
}

function ProviderIcon({ provider }: { provider: Provider }) {
  return (
    <svg className="provider-icon" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      {provider === 'OpenAI' && (
        <g fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          {[0, 60, 120, 180, 240, 300].map(angle => (
            <path key={angle} transform={`rotate(${angle} 12 12)`} d="M8 9.69V6a5 5 0 0 1 9.33-2.5L19 6.4" />
          ))}
        </g>
      )}
      {provider === 'Anthropic' && <path d="M1 20 7.4 4h3.5l6.4 16h-3.6l-1.3-3.5H5.9L4.6 20Zm6-6.5h4.3L9.15 7.8ZM13.5 4H17l6.4 16h-3.5Z" />}
      {provider === 'Google' && <path d="M22 10.2H12v3.9h5.8a6.2 6.2 0 1 1-1.6-6.7l3-3A10.3 10.3 0 1 0 22 10.2Z" />}
    </svg>
  )
}

type ProviderStripProps = {
  selected: Provider
  onSelect: (provider: Provider) => void
}

export function ProviderStrip({ selected, onSelect }: ProviderStripProps) {
  return (
    <div className="provider-strip" role="group" aria-label="AI providers">
      {providers.map(provider => (
        <button key={provider} type="button" className="provider-tab"
          aria-label={provider === 'OpenAI' ? provider : `${provider} (preview)`}
          aria-pressed={selected === provider} onClick={() => onSelect(provider)}>
          <ProviderIcon provider={provider} />
          <span className="provider-name"><span>{provider}</span></span>
          <span className="provider-tooltip" aria-hidden="true">{provider}</span>
        </button>
      ))}
    </div>
  )
}
