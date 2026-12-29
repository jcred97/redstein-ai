import { useEffect, useId, useRef, useState } from 'react'
import type { ChatManagerStatus, ChatModelChoice, ChatModelManagerBridge } from '../../bridge/localModels'
import { Dialog } from '../../shared/ui/Dialog'
import './ChatModelManager.css'

type Props = { manager: ChatModelManagerBridge }

function size(bytes: number) {
  if (bytes < 1e9) return Math.round(bytes / 1e6) + ' MB'
  return (bytes / 1e9).toFixed(2) + ' GB'
}

function useChatInstall(manager: ChatModelManagerBridge) {
  const [status, setStatus] = useState<ChatManagerStatus>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const previous = useRef<ChatManagerStatus>(undefined)

  function update(next: ChatManagerStatus) {
    const last = previous.current
    if (last && next.choices.some(({ id }) => next.registered[id] !== last.registered[id])) {
      window.dispatchEvent(new Event('local-model-library-changed'))
    }
    previous.current = next
    setStatus(next)
  }

  function refresh() {
    setError('')
    setRevision(value => value + 1)
  }

  useEffect(() => {
    window.addEventListener('local-model-library-edited', refresh)
    return () => window.removeEventListener('local-model-library-edited', refresh)
  }, [])

  useEffect(() => {
    if (busy || error) return
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    async function poll() {
      try {
        const next = await manager.managerStatus()
        if (disposed) return
        update(next)
        if (next.active) timer = setTimeout(poll, 750)
      } catch {
        if (!disposed) setError('Could not read installation status.')
      }
    }
    void poll()
    return () => { disposed = true; clearTimeout(timer) }
  }, [manager, busy, error, revision])

  async function run(action: () => Promise<ChatManagerStatus | void>) {
    setBusy(true)
    setError('')
    try {
      const next = await action()
      update(next ?? await manager.managerStatus())
      refresh()
    } catch {
      setError('Could not update the installation. Check the Redstein folder and try again.')
    } finally {
      setBusy(false)
    }
  }

  return { status, busy, error, refresh, run }
}

function ModelChoice({ model, status, busy, selected, toggle, verify }: {
  model: ChatModelChoice
  status: ChatManagerStatus
  busy: boolean
  selected: boolean
  toggle: () => void
  verify?: () => void
}) {
  const { id, label, name, category } = model
  const projector = status.projectors[id]
  const state = projector?.state
  const invalid = state === 'invalid'
  const installed = status.installed[id]
  const detailId = useId()
  const noteId = useId()
  const note = !projector ? 'Text only'
    : invalid ? 'Vision projector failed verification'
    : state === 'verified' ? 'Vision projector verified'
    : status.registered[id] ? 'Model installed. Only the vision projector is missing.' : undefined
  const description = note ? detailId + ' ' + noteId : detailId
  return (
    <div className="chat-model-choice">
      <label>
        <input type="checkbox" aria-label={label} aria-describedby={description}
          disabled={busy || invalid || installed} checked={selected || installed} onChange={toggle} />
        <span>
          <strong>{label}</strong>
          <small>
            <span id={detailId}>{name !== label && name + ' · '}{category === 'standard' ? 'Local' : 'Uncensored'}</span>
            {note && <span id={noteId} data-state={state ?? 'text'}>{note}</span>}
          </small>
        </span>
        {!invalid && <span>{installed ? 'Available' : size(status.downloadBytes[id])}</span>}
      </label>
      {verify && projector && state !== 'missing' && <div className="provider-actions">
        <button type="button" aria-label={'Verify ' + label + ' projector'} aria-describedby={description}
          disabled={busy} onClick={verify}>Verify projector</button>
      </div>}
      {projector && invalid && <p role="alert">
        Move this file out of the vision folder and choose Verify projector. Then select the model and choose Install selected.
        <bdi>{status.directory}\vision\{projector.filename}</bdi>
      </p>}
    </div>
  )
}

function ChatModels({ manager, onNext }: Props & { onNext?: () => void }) {
  const { status, busy, error, refresh, run } = useChatInstall(manager)
  const [selected, setSelected] = useState<string[]>([])
  const models = status?.choices.filter(model => !onNext || model.isDefault) ?? []
  const active = status?.active
  const verifying = active?.projector === 'verify'
  const pending = models.filter(({ id }) =>
    selected.includes(id) && !status?.installed[id] && status?.projectors[id]?.state !== 'invalid'
  ).map(model => model.id)
  const allDefaults = onNext && pending.length > 1 && pending.length === models.length
  const target = allDefaults ? 'all' : pending.length === 1 ? pending[0] : pending
  const total = pending.reduce((sum, id) => sum + (status?.downloadBytes[id] ?? 0), 0)
  const installed = status && models.length > 0 && models.every(({ id }) => status.installed[id])
  const finished = !!selected.length && selected.every(id => status?.installed[id]) && !active && !busy
  const skip = installed && !active && !selected.length

  useEffect(() => {
    if (skip) onNext?.()
  }, [skip, onNext])

  useEffect(() => {
    if (!onNext && status && !status.active) {
      setSelected(current => current.filter(id => !status.installed[id]))
    }
  }, [onNext, status])

  if (onNext && (skip || (!status && !error))) return null
  const title = onNext ? 'Set up local chat models' : 'Chat model manager'
  const progress = active && <>
    <div role="status">{active.phase}…</div>
    <progress aria-label={verifying ? 'Verification progress' : 'Installation progress'} max={active.total || 1}
      value={active.total ? active.received : undefined} />
    {active.total > 0 && <p>{size(active.received)} / {size(active.total)}</p>}
  </>
  const body = <>
    <h2 id="chat-models-title">{title}</h2>
    {!status && !error && <div role="status">Checking local chat models and vision projectors…</div>}
    {active ? progress : finished && onNext ? (
      <p role="status">Installation complete. Select a model in a new chat. Redstein loads it when you send a message.</p>
    ) : status && <>
      <p>Each vision model includes its matching vision projector. Redstein reuses matching files and verifies new downloads from Hugging Face.</p>
      <div className="chat-model-choices">
        {models.map(model => {
          const { id } = model
          return <ModelChoice key={id} model={model} status={status} busy={busy} selected={pending.includes(id)}
            toggle={() => setSelected(current => current.includes(id)
              ? current.filter(item => item !== id) : [...current, id])}
            verify={!onNext || status.projectors[id]?.state === 'invalid'
              ? () => void run(() => manager.verifyProjector(id)) : undefined} />
        })}
      </div>
      {!installed && <div className="chat-model-total"><span>Maximum download</span><strong>{size(total)}</strong></div>}
      <p>Sending a message with a Local or Uncensored model permanently limits that chat to local models.</p>
    </>}
    {status && <div className="chat-model-folder">
      <strong>{verifying ? 'Vision folder' : 'Download folder'}</strong>
      <p>{status.directory}{verifying && '\\vision'}</p>
    </div>}
    {(error || status?.error) && <p role="alert">{error || status?.error}</p>}
    <footer className={onNext ? undefined : 'provider-actions'}>
      {error && <button type="button" disabled={busy} onClick={refresh}>Retry</button>}
      {active ? <button type="button" disabled={busy} onClick={() => void run(() => manager.cancelInstall())}>
        {verifying ? 'Cancel verification' : 'Cancel installation'}
      </button>
        : finished && onNext ? <button type="button" className="provider-save" onClick={onNext}>Next</button>
        : <>
          {onNext && <button type="button" disabled={busy} onClick={onNext}>Skip for now</button>}
          {status && !installed && <button type="button" className="provider-save" disabled={busy || !pending.length}
            onClick={() => void run(() => manager.install(target))}>Install selected</button>}
        </>}
    </footer>
  </>

  if (onNext) return (
    <Dialog className="chat-models" aria-labelledby="chat-models-title" busy={busy || !!active} onCancel={onNext}>
      {body}
    </Dialog>
  )
  return <section className="provider-card chat-models" aria-labelledby="chat-models-title">{body}</section>
}

export function ChatModelManager({ manager }: Props) {
  return <ChatModels manager={manager} />
}

export function ChatSetupWizard({ manager, onNext }: Props & { onNext: () => void }) {
  return <ChatModels manager={manager} onNext={onNext} />
}
