import { useEffect, useState } from 'react'
import type {
  LibraryResult, LocalBackend, LocalModel, LocalModelCategory, LocalModelLibrary,
  RuntimeStatus,
} from '../../bridge/localModels'
import { localModelName } from '../../shared/modelName'
import { useLocalModelRuntime } from './useLocalModelRuntime'
import './LocalModelLibraryCard.css'

const categories = { standard: 'Standard', uncensored: 'Uncensored' }
const fileStatus = { available: 'File available', missing: 'File missing', changed: 'File changed' }
const verifying = 'Checking the file and verifying its SHA-256 hash. Large models can take a while.'

type Panel = { action: 'add' }
  | { action: 'edit' | 'remove' | 'relink'; id: string }
  | { action: 'load'; id: string; vision?: boolean }

function gib(bytes: number) {
  return (bytes / 2 ** 30).toFixed(1) + ' GiB'
}

function remainingTime(deadline: number) {
  const seconds = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

function RuntimeDetails({ status, unload, savingIdle }: { status: RuntimeStatus; unload: () => void; savingIdle: boolean }) {
  const { phase, backend, contextSize, memory, error } = status
  const split = phase === 'ready' ? status.split : undefined
  const device = split ? 'CPU + NVIDIA CUDA' : backend === 'cuda' ? 'NVIDIA CUDA' : 'CPU'
  return (
    <>
      {phase === 'loading' && <p role="status">{backend
        ? `Checking memory, loading on ${device} and testing local chat…`
        : 'Checking available memory and choosing how to load the model…'}</p>}
      {phase === 'ready' && <p role="status">Loaded on {device}. Local chat check passed.{status.vision && ' Vision is active.'}</p>}
      {split && <small>Automatic split · GPU layers {split.gpuLayers} · CPU layers {split.totalLayers - split.gpuLayers}</small>}
      {phase === 'ready' && !!contextSize && <small>Context window · {contextSize.toLocaleString('en-US')} tokens</small>}
      {phase === 'ready' && !!status.idleMinutes && status.busy && <p>The idle timer starts after this reply.</p>}
      {phase === 'ready' && !!status.idleMinutes && !status.busy && !!status.idleDeadline && (
        <p role="timer">Unloads in {remainingTime(status.idleDeadline)}</p>
      )}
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
          <button type="button" disabled={savingIdle || status.busy} onClick={unload}>{phase === 'loading' ? 'Cancel load' : 'Unload'}</button>
        </div>
      )}
    </>
  )
}

function details(model: LocalModel) {
  const size = model.size >= 1e9 ? (model.size / 1e9).toFixed(1) + ' GB' : Math.ceil(model.size / 1e6) + ' MB'
  return [model.architecture, model.quantization, size, model.hasChatTemplate ? 'Chat template' : 'No chat template']
    .filter(Boolean).join(' · ')
}

function ModelForm({ model, busy, cancel, submit }: {
  model?: LocalModel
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
          <select required autoFocus={!model} value={category}
            onChange={event => setCategory(event.target.value as LocalModelCategory)}>
            {!model && <option value="" disabled>Choose a category</option>}
            <option value="standard">{categories.standard}</option>
            <option value="uncensored">{categories.uncensored}</option>
          </select>
        </label>
        <div className="provider-actions">
          <button type="button" onClick={cancel}>Cancel</button>
          <button type="submit" className="provider-save" disabled={!category || (!!model && !name.trim())}>
            {model ? 'Save' : 'Choose GGUF file…'}
          </button>
        </div>
      </fieldset>
    </form>
  )
}

export function LocalModelLibraryCard({ library }: { library: LocalModelLibrary }) {
  const [models, setModels] = useState<LocalModel[]>()
  const [panel, setPanel] = useState<Panel>()
  const [pending, setPending] = useState('Checking files…')
  const [error, setError] = useState('')
  const { status, load, unload, savingIdle, idleError, setIdleMinutes } = useLocalModelRuntime(library)

  function show(next?: Panel) {
    setPanel(next)
    setError('')
  }

  async function run(message: string, operation: () => Promise<LibraryResult>, editing = true) {
    setPending(message)
    setError('')
    try {
      const result = await operation()
      if ('error' in result) setError(result.error)
      if ('models' in result) {
        setModels(result.models)
        show()
        if (editing) window.dispatchEvent(new Event('local-model-library-edited'))
      }
    } catch {
      setError('Could not access the model library. Try again.')
    } finally {
      setPending('')
    }
  }

  function refresh() {
    void run('Checking files…', () => library.list(), false)
  }

  useEffect(() => {
    refresh()
    window.addEventListener('local-model-library-changed', refresh)
    return () => window.removeEventListener('local-model-library-changed', refresh)
  }, [library])

  function testModel(id: string, backend: LocalBackend | 'auto') {
    const vision = panel?.action === 'load' && panel.vision
    show()
    void load(id, backend, vision)
  }

  const locked = !!pending || !!panel || savingIdle || status?.phase !== 'idle'
  const runtime = status && <RuntimeDetails status={status} unload={unload} savingIdle={savingIdle} />
  const feedback = pending ? <p role="status">{pending}</p> : error && <p role="alert">{error}</p>

  return (
    <section className="provider-card connection-rows model-library" aria-labelledby="library-title">
      <div className="provider-row">
        <div className="library-line">
          <h2 id="library-title">Local model library</h2>
          <div className="provider-actions">
            <button type="button" disabled={locked} onClick={refresh}>Refresh library</button>
            <button type="button" className="provider-save" disabled={locked || !models}
              onClick={() => show({ action: 'add' })}>Add GGUF</button>
          </div>
        </div>
        <p>Add GGUF links an existing file in place. Use Load model for Coding, custom models or to choose CPU or NVIDIA CUDA.</p>
        <div className="library-line">
          <div className="provider-details">
            <label htmlFor="model-idle-timeout">Unload idle model after</label>
            <small id="model-idle-hint">Free memory between replies. Ask Redstein reloads a selected default on Send.</small>
          </div>
          <select id="model-idle-timeout" aria-describedby="model-idle-hint" value={status?.idleMinutes ?? 15}
            disabled={savingIdle || !status || status.phase === 'loading' || status.phase === 'unloading'}
            onChange={event => void setIdleMinutes(Number(event.target.value))}>
            {[5, 15, 30, 60].map(minutes => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
            <option value={0}>Never</option>
          </select>
        </div>
        {idleError && <p role="alert">{idleError}</p>}
        {!models?.some(model => model.id === status?.id) && runtime}
        {panel?.action === 'add' && (
          <ModelForm busy={!!pending} cancel={() => show()}
            submit={(_, category) => void run(verifying, () => library.add(category))} />
        )}
        {(!panel || !('id' in panel)) && feedback}
      </div>
      {models?.map(model => {
        const action = panel && 'id' in panel && panel.id === model.id ? panel.action : undefined
        const current = status?.id === model.id
        const displayName = localModelName(model)
        return (
          <section key={model.id} className="provider-row" aria-label={displayName}>
            <div className="library-line">
              <div className="provider-details">
                <h3>{displayName}</h3>
                <p>{categories[model.category]} · {details(model)}</p>
                <small><span data-status={model.status}>{fileStatus[model.status]}</span> · {model.fileName}</small>
              </div>
              {!action && (
                <div className="provider-actions">
                  {model.status === 'available' && <button type="button" disabled={locked}
                    onClick={() => show({ action: 'load', id: model.id })}>
                    {current && status.error ? 'Retry load' : 'Load model'}
                  </button>}
                  {model.status !== 'available' && <button type="button" disabled={locked}
                    onClick={() => show({ action: 'relink', id: model.id })}>Relink</button>}
                  <button type="button" disabled={locked} onClick={() => show({ action: 'edit', id: model.id })}>Edit</button>
                  <button type="button" disabled={locked} onClick={() => show({ action: 'remove', id: model.id })}>Remove</button>
                </div>
              )}
            </div>
            {current && runtime}
            {panel?.action === 'load' && panel.id === model.id && (
              <>
                <p>Redstein checks memory and runs a short local chat test with a sample prompt.
                  Choose <strong>Load automatically</strong> to let Redstein select the hardware based on available memory.</p>
                {(model.redsteinStandard || model.redsteinUncensored) && (
                  <div>
                    <label className="library-vision">
                      <input type="checkbox" checked={!!panel.vision} aria-describedby="vision-load-hint"
                        onChange={event => setPanel({ ...panel, vision: event.target.checked })} />
                      Load with vision
                    </label>
                    <small id="vision-load-hint">Uses extra memory for this load. The projector is included in the model download.</small>
                  </div>
                )}
                <div className="provider-actions">
                  <button type="button" onClick={() => show()}>Cancel</button>
                  <button type="button" disabled={savingIdle} onClick={() => testModel(model.id, 'auto')}>Load automatically</button>
                  <button type="button" disabled={savingIdle} onClick={() => testModel(model.id, 'cpu')}>Load on CPU</button>
                  <button type="button" disabled={savingIdle} onClick={() => testModel(model.id, 'cuda')}>Load on NVIDIA CUDA</button>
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
