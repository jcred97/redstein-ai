import { useEffect, useState } from 'react'
import type {
  DiscoveryResult, LibraryResult, LocalBackend, LocalModel, LocalModelCategory, LocalModelLibrary,
  OllamaCandidate, RuntimeStatus,
} from '../../bridge/localModels'
import { useLocalModelRuntime } from './useLocalModelRuntime'
import { CopyOllamaModel } from './CopyOllamaModel'
import './LocalModelLibraryCard.css'

const categories = { standard: 'Standard', uncensored: 'Uncensored' }
const fileStatus = { available: 'File available', missing: 'File missing', changed: 'File changed' }
const verifying = 'Checking the file and verifying its SHA-256 hash. Large models can take a while.'

type Panel = { action: 'add' } | { action: 'discover'; candidates: OllamaCandidate[] }
  | { action: 'edit' | 'remove' | 'relink' | 'load' | 'copy'; id: string }

function gib(bytes: number) {
  return (bytes / 2 ** 30).toFixed(1) + ' GiB'
}

function RuntimeDetails({ status, unload }: { status: RuntimeStatus; unload: () => void }) {
  const { phase, backend, memory, error } = status
  const device = backend === 'cuda' ? 'NVIDIA CUDA' : 'CPU'
  return (
    <>
      {phase === 'loading' && <p role="status">Checking memory, loading on {device} and testing local chat…</p>}
      {phase === 'ready' && <p role="status">Loaded on {device}. Local chat check passed.</p>}
      {phase === 'unloading' && <p role="status">Unloading model…</p>}
      {memory && (
        <small>
          RAM at load time · {gib(memory.freeRam)} free · {gib(memory.requiredRam)} estimated need
          {memory.requiredVram !== undefined && (
            <><br />VRAM at load time · {memory.freeVram === undefined ? 'Free memory unknown' : gib(memory.freeVram) + ' free'}
              {' · '}{gib(memory.requiredVram)} estimated need</>
          )}
        </small>
      )}
      {error && <p role="alert">{error}</p>}
      {(phase === 'loading' || phase === 'ready') && (
        <div className="provider-actions">
          <button type="button" onClick={unload}>{phase === 'loading' ? 'Cancel load' : 'Unload'}</button>
        </div>
      )}
    </>
  )
}

function details(model: OllamaCandidate) {
  const size = model.size >= 1e9 ? (model.size / 1e9).toFixed(1) + ' GB' : Math.ceil(model.size / 1e6) + ' MB'
  return [model.architecture, model.quantization, size, model.hasChatTemplate ? 'Chat template' : 'No chat template']
    .filter(Boolean).join(' · ')
}

function ModelForm({ model, busy, cancel, submit, addLabel }: {
  model?: LocalModel
  addLabel?: string
  busy: boolean
  cancel: () => void
  submit: (name: string, category: LocalModelCategory) => void
}) {
  const [name, setName] = useState(model?.name ?? '')
  const [category, setCategory] = useState<LocalModelCategory | ''>(model?.category ?? '')

  return (
    <form onSubmit={event => {
      event.preventDefault()
      if (category && (!model || name.trim())) submit(name.trim(), category)
    }}>
      <fieldset disabled={busy} className="library-form">
        {model && <label>Display name
          <input autoFocus required maxLength={120} value={name} onChange={event => setName(event.target.value)} />
        </label>}
        <label>Category
          <select required autoFocus={!model && !addLabel} value={category}
            onChange={event => setCategory(event.target.value as LocalModelCategory)}>
            {!model && <option value="" disabled>Choose a category</option>}
            <option value="standard">{categories.standard}</option>
            <option value="uncensored">{categories.uncensored}</option>
          </select>
        </label>
        <div className="provider-actions">
          <button type="button" onClick={cancel}>Cancel</button>
          <button type="submit" className="provider-save" disabled={!category || (!!model && !name.trim())}>
            {model ? 'Save' : addLabel ?? 'Choose GGUF file…'}
          </button>
        </div>
      </fieldset>
    </form>
  )
}

function OllamaReview({ candidates, busy, cancel, add }: {
  candidates: OllamaCandidate[]
  busy: boolean
  cancel: () => void
  add: (id: string, category: LocalModelCategory) => void
}) {
  const [selected, setSelected] = useState('')
  const candidate = candidates.find(item => item.id === selected)

  return (
    <>
      {candidates.length ? (
        <>
          <p>If Ollama deletes the linked file, Redstein will show “File missing” in the library.
            After adding a model, choose Copy to Redstein to keep a separate file.</p>
          <label>Ollama model
            <select autoFocus disabled={busy} value={selected} onChange={event => setSelected(event.target.value)}>
              <option value="" disabled>Choose a model</option>
              {candidates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        </>
      ) : <p role="status">No new supported Ollama model files found.</p>}
      {candidate ? (
        <>
          <p>{details(candidate)}</p>
          <ModelForm key={candidate.id} busy={busy} cancel={cancel} addLabel="Add to library"
            submit={(_, category) => add(candidate.id, category)} />
        </>
      ) : (
        <div className="provider-actions">
          <button type="button" onClick={cancel}>{candidates.length ? 'Cancel' : 'Close'}</button>
        </div>
      )}
    </>
  )
}

export function LocalModelLibraryCard({ library }: { library: LocalModelLibrary }) {
  const [models, setModels] = useState<LocalModel[]>()
  const [panel, setPanel] = useState<Panel>()
  const [copyNotice, setCopyNotice] = useState<{ id: string; message: string }>()
  const [pending, setPending] = useState('Checking files…')
  const [error, setError] = useState('')
  const { status, load, unload } = useLocalModelRuntime(library)

  function show(next?: Panel) {
    setCopyNotice(undefined)
    setPanel(next)
    setError('')
  }

  async function run(message: string, operation: () => Promise<LibraryResult | DiscoveryResult>) {
    setCopyNotice(undefined)
    setPending(message)
    setError('')
    try {
      const result = await operation()
      if ('error' in result) setError(result.error)
      if ('candidates' in result) show({ action: 'discover', candidates: result.candidates })
      if ('models' in result) {
        setModels(result.models)
        show()
      }
    } catch {
      setError('Could not access the model library. Try again.')
    } finally {
      setPending('')
    }
  }

  function refresh() {
    void run('Checking files…', () => library.list())
  }

  useEffect(refresh, [library])

  function testModel(id: string, backend: LocalBackend) {
    show()
    void load(id, backend)
  }

  const locked = !!pending || !!panel || status?.phase !== 'idle'
  const runtime = status && <RuntimeDetails status={status} unload={unload} />
  const feedback = pending ? <p role="status">{pending}</p> : error && <p role="alert">{error}</p>

  return (
    <section className="provider-card connection-rows model-library" aria-labelledby="library-title">
      <div className="provider-row">
        <div className="library-line">
          <h2 id="library-title">Local model library</h2>
          <div className="provider-actions">
            <button type="button" disabled={locked} onClick={refresh}>Refresh library</button>
            <button type="button" disabled={locked || !models}
              onClick={() => void run('Looking for Ollama models…', () => library.discoverOllama())}>
              Discover Ollama models
            </button>
            <button type="button" className="provider-save" disabled={locked || !models}
              onClick={() => show({ action: 'add' })}>Add GGUF</button>
          </div>
        </div>
        <p>Adding a model links its file without copying or running it. Load a model, then select it under Local or Uncensored in a new Ask Redstein or Coding chat.</p>
        {!models?.some(model => model.id === status?.id) && runtime}
        {panel?.action === 'add' && (
          <ModelForm busy={!!pending} cancel={() => show()}
            submit={(_, category) => void run(verifying, () => library.add(category))} />
        )}
        {panel?.action === 'discover' && (
          <OllamaReview candidates={panel.candidates} busy={!!pending} cancel={() => show()}
            add={(id, category) => void run(verifying, () => library.addOllama(id, category))} />
        )}
        {(!panel || !('id' in panel)) && feedback}
      </div>
      {models?.map(model => {
        const action = panel && 'id' in panel && panel.id === model.id ? panel.action : undefined
        const current = status?.id === model.id
        return (
          <section key={model.id} className="provider-row" aria-label={model.name}>
            <div className="library-line">
              <div className="provider-details">
                <h3>{model.name}</h3>
                <p>{categories[model.category]} · {details(model)}</p>
                <small><span data-status={model.status}>{fileStatus[model.status]}</span> · {model.fileName}</small>
              </div>
              {!action && (
                <div className="provider-actions">
                  {model.status === 'available' && <button type="button" disabled={locked}
                    onClick={() => show({ action: 'load', id: model.id })}>
                    {current && status.error ? 'Retry load' : 'Load model'}
                  </button>}
                  {model.status === 'available' && model.storage === 'ollama' && (
                    <button type="button" disabled={locked} onClick={() => show({ action: 'copy', id: model.id })}>
                      Copy to Redstein
                    </button>
                  )}
                  {model.status !== 'available' && <button type="button" disabled={locked}
                    onClick={() => show({ action: 'relink', id: model.id })}>Relink</button>}
                  <button type="button" disabled={locked} onClick={() => show({ action: 'edit', id: model.id })}>Edit</button>
                  <button type="button" disabled={locked} onClick={() => show({ action: 'remove', id: model.id })}>Remove</button>
                </div>
              )}
            </div>
            {current && runtime}
            {copyNotice?.id === model.id && <p role="status">{copyNotice.message}</p>}
            {action === 'copy' && (
              <CopyOllamaModel library={library} model={model} close={() => show()} finish={updated => {
                if (updated) setModels(updated)
                show()
                setCopyNotice({ id: model.id, message: updated
                  ? 'Copy verified. Redstein now uses the separate GGUF file.'
                  : 'Copy cancelled. Redstein still links to the Ollama file.' })
              }} />
            )}
            {action === 'load' && (
              <>
                <p>Redstein checks memory and runs a short local chat test with a sample prompt.
                  The model stays loaded until you unload it or quit Redstein.</p>
                <div className="provider-actions">
                  <button type="button" onClick={() => show()}>Cancel</button>
                  <button type="button" onClick={() => testModel(model.id, 'cpu')}>Load on CPU</button>
                  <button type="button" onClick={() => testModel(model.id, 'cuda')}>Load on NVIDIA CUDA</button>
                </div>
              </>
            )}
            {action === 'edit' && (
              <ModelForm model={model} busy={!!pending} cancel={() => show()}
                submit={(name, category) => void run('Saving…', () => library.update(model.id, name, category))} />
            )}
            {(action === 'remove' || action === 'relink') && (
              <>
                <p>{action === 'remove' ? 'Remove this model from the library? The file will stay on disk.'
                  : 'Choose the original file or an identical copy. Redstein checks that the contents match.'}</p>
                <div className="provider-actions">
                  <button type="button" disabled={!!pending} onClick={() => show()}>Cancel</button>
                  {action === 'remove'
                    ? <button type="button" className="provider-save" disabled={!!pending}
                        onClick={() => void run('Removing…', () => library.remove(model.id))}>Remove from library</button>
                    : <button type="button" className="provider-save" disabled={!!pending}
                        onClick={() => void run(verifying, () => library.relink(model.id))}>Choose matching file…</button>}
                </div>
              </>
            )}
            {action && feedback}
          </section>
        )
      })}
    </section>
  )
}
