import './ProviderStrip.css'

const providers = ['OpenAI', 'Anthropic', 'Google', 'Local'] as const
const modelProviders = [...providers, 'Uncensored'] as const
export type Provider = typeof modelProviders[number]

export function ProviderIcon({ provider }: { provider: Provider }) {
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
      {provider === 'Local' && (
        <g fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
          <path d="m12 2 9 5v10l-9 5-9-5V7z" />
          <path d="m3 7 9 5 9-5m-9 5v10" />
        </g>
      )}
      {provider === 'Uncensored' && (
        <path fillRule="evenodd" d="M2 2q3 4 7 4a11 11 0 0 1 6 0q4 0 7-4 0 5-2 8a8.5 8.5 0 1 1-16 0Q2 7 2 2Z
          M6 10l5 2.5Q7 15 6 10Zm12 0-5 2.5q4 2.5 5-2.5ZM7 16q5 2 10 0-5 7-10 0Z" />
      )}
    </svg>
  )
}

type ProviderStripProps = {
  variant: 'connections' | 'models'
  selected: Provider
  onSelect: (provider: Provider) => void
}

export function ProviderStrip({ selected, onSelect, variant }: ProviderStripProps) {
  const tabs = variant === 'models' ? modelProviders : providers
  return (
    <div className="provider-strip" role="group" aria-label="AI providers">
      {tabs.map(provider => {
        const name = variant === 'models' && provider === 'OpenAI' ? 'ChatGPT' : provider
        return (
          <button key={provider} type="button" className="provider-tab"
            aria-label={provider === 'Anthropic' || provider === 'Google' ? `${name} (preview)` : name}
            aria-pressed={selected === provider} onClick={() => onSelect(provider)}>
            <ProviderIcon provider={provider} />
            <span className="provider-name"><span>{name}</span></span>
            <span className="provider-tooltip" aria-hidden="true">{name}</span>
          </button>
        )
      })}
    </div>
  )
}
