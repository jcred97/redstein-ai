import type { OllamaModel } from '../../bridge/models'
import { useOllamaModels } from '../../shared/hooks/useOllamaModels'
import { ProviderIcon } from '../../shared/ui/ProviderStrip'

function diskSize(bytes: number) {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`
}

function ModelGroup({ title, models }: { title: 'Standard' | 'Uncensored'; models: OllamaModel[] }) {
  const heading = `ollama-${title}`
  return (
    <section className="provider-row ollama-group" aria-labelledby={heading}>
      <h3 id={heading}><ProviderIcon provider={title === 'Standard' ? 'Local' : 'Uncensored'} />{title}</h3>
      {models.length === 0 ? <p>None installed</p> : (
        <ul>
          {models.map(model => (
            <li key={model.name}>
              <div>
                <span>{model.name}</span>
                {(model.parameterSize || model.quantization) && (
                  <small>{[model.parameterSize, model.quantization].filter(Boolean).join(' · ')}</small>
                )}
              </div>
              <span>{diskSize(model.size)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function OllamaConnectionCard() {
  const { models, error, loading, refresh } = useOllamaModels(true)
  return (
    <>
      <div className="provider-card connection-rows">
        <section className="provider-row" aria-labelledby="ollama-title">
          <div className="provider-row-main">
            <div className="provider-details">
              <h2 id="ollama-title">Ollama</h2>
              {models && <p>{models.length} {models.length === 1 ? 'model' : 'models'} on this PC</p>}
            </div>
            <span className="provider-status" role="status" data-state={loading ? 'connecting' : error ? 'offline' : 'connected'}>
              {loading ? 'Checking…' : error ? 'Unavailable' : 'Connected'}
            </span>
            <div className="provider-actions">
              <button type="button" disabled={loading} onClick={refresh}>{error ? 'Retry' : 'Refresh'}</button>
            </div>
          </div>
          {error && <p role="alert">{error}</p>}
          {models?.length === 0 && <p>No models installed.</p>}
        </section>
        {!!models?.length && (
          <>
            <ModelGroup title="Standard" models={models.filter(model => model.category === 'standard')} />
            <ModelGroup title="Uncensored" models={models.filter(model => model.category === 'uncensored')} />
          </>
        )}
      </div>
      <p className="connection-note">Redstein groups Ollama models by name. Checking the list does not load or run them.</p>
    </>
  )
}
