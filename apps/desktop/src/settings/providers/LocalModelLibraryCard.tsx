import { useEffect, useState } from 'react'
import type { LibraryResult, LocalModel, LocalModelCategory, LocalModelLibrary } from '../../bridge/localModels'
import './LocalModelLibraryCard.css'

const categories = { standard: 'Standard', uncensored: 'Uncensored' }
const fileStatus = { available: 'File available', missing: 'File missing', changed: 'File changed' }
const verifying = 'Checking the file and verifying its SHA-256 hash. Large models can take a while.'

type Panel = { action: 'add' } | { action: 'edit' | 'remove' | 'relink'; id: string }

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

  function show(next?: Panel) {
    setPanel(next)
    setError('')
  }

  async function run(message: string, operation: () => Promise<LibraryResult>) {
    setPending(message)
    setError('')
    try {
      const result = await operation()
      if ('error' in result) setError(result.error)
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

  const locked = !!pending || !!panel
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
        <p>Redstein links to files on this PC without copying or running them. Chats still use Ollama.</p>
        {panel?.action === 'add' && (
          <ModelForm busy={!!pending} cancel={() => show()}
            submit={(_, category) => void run(verifying, () => library.add(category))} />
        )}
        {(!panel || panel.action === 'add') && feedback}
      </div>
      {models?.map(model => {
        const action = panel && 'id' in panel && panel.id === model.id ? panel.action : undefined
        const details = [categories[model.category], model.architecture, model.quantization,
          model.size >= 1e9 ? (model.size / 1e9).toFixed(1) + ' GB' : Math.ceil(model.size / 1e6) + ' MB',
          model.hasChatTemplate ? 'Chat template' : 'No chat template']
        return (
          <section key={model.id} className="provider-row" aria-label={model.name}>
            <div className="library-line">
              <div className="provider-details">
                <h3>{model.name}</h3>
                <p>{details.filter(Boolean).join(' · ')}</p>
                <small><span data-status={model.status}>{fileStatus[model.status]}</span> · {model.fileName}</small>
              </div>
              {!action && (
                <div className="provider-actions">
                  {model.status !== 'available' && <button type="button" disabled={locked}
                    onClick={() => show({ action: 'relink', id: model.id })}>Relink</button>}
                  <button type="button" disabled={locked} onClick={() => show({ action: 'edit', id: model.id })}>Edit</button>
                  <button type="button" disabled={locked} onClick={() => show({ action: 'remove', id: model.id })}>Remove</button>
                </div>
              )}
            </div>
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
