import { useEffect, useRef, useState } from 'react'
import type { ChatManagerStatus, ChatModelManagerBridge, LocalModelCategory } from '../../bridge/localModels'
import { Dialog } from '../../shared/ui/Dialog'
import './ChatModelManager.css'

type Props = { manager: ChatModelManagerBridge }

const models = [
  ['standard', 'Gemma 4 12B IT QAT', 'Redstein Standard · Local'],
  ['uncensored', 'Qwen 3.5 9B Uncensored', 'Redstein Uncensored · Local only'],
] as const

function size(bytes: number, projector = false) {
  if (projector) return Math.round(bytes / 1e6) + ' MB'
  return (bytes / 1e9).toFixed(2) + ' GB'
}

function useChatInstall(manager: ChatModelManagerBridge, includeProjectors: boolean) {
  const [status, setStatus] = useState<ChatManagerStatus>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const previous = useRef<ChatManagerStatus>(undefined)

  function readStatus() {
    return includeProjectors ? manager.managerStatus(true) : manager.managerStatus()
  }

  function update(next: ChatManagerStatus) {
    const last = previous.current
    if (last && models.some(([id]) => next.installed[id] && !last.installed[id])) {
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
        const next = await readStatus()
        if (disposed) return
        update(next)
        if (next.active) timer = setTimeout(poll, 750)
      } catch {
        if (!disposed) setError('Could not read installation status.')
      }
    }
    void poll()
    return () => { disposed = true; clearTimeout(timer) }
  }, [manager, includeProjectors, busy, error, revision])

  async function run(action: () => Promise<ChatManagerStatus | void>) {
    setBusy(true)
    setError('')
    try {
      const next = await action()
      update(next ?? await readStatus())
      refresh()
    } catch {
      setError('Could not update the installation. Check the Redstein folder and try again.')
    } finally {
      setBusy(false)
    }
  }

  return { status, busy, error, refresh, run }
}

const projectorLabels = { missing: 'Not installed', verified: 'Verified', invalid: 'Verification failed' }

function VisionProjectors({ status, busy, onInstall, onVerify }: {
  status: ChatManagerStatus
  busy: boolean
  onInstall: (id: LocalModelCategory) => void
  onVerify: (id: LocalModelCategory) => void
}) {
  const { projectors, directory } = status
  if (!projectors) return null
  return (
    <section className="chat-projectors" aria-labelledby="vision-projectors-title">
      <h3 id="vision-projectors-title">Vision projectors</h3>
      <p>These optional files prepare local models to read images. Image attachments are not available yet.</p>
      {models.map(([id, name]) => {
        const { state, filename, bytes } = projectors[id]
        const missing = state === 'missing'
        const action = missing ? 'Install' : 'Verify'
        const details = 'projector-' + id
        return (
          <div className="chat-projector-row" key={id}>
            <div className="provider-details">
              <strong>{name}</strong>
              <div id={details}>
                <span data-state={state}>{projectorLabels[state]}</span> · {size(bytes, true)}
                {!status.installed[id] && <small>Install the matching chat model first.</small>}
              </div>
            </div>
            <div className="provider-actions">
              <button type="button" aria-label={action + ' ' + name + ' projector'} aria-describedby={details}
                disabled={busy || (missing && !status.installed[id])}
                onClick={() => missing ? onInstall(id) : onVerify(id)}>{action}</button>
            </div>
            {state === 'invalid' && <p role="alert">
              Move the existing file out of the vision folder, then select Verify to check again.
              <bdi>{directory}\vision\{filename}</bdi>
            </p>}
          </div>
        )
      })}
    </section>
  )
}

function ChatModels({ manager, onNext }: Props & { onNext?: () => void }) {
  const { status, busy, error, refresh, run } = useChatInstall(manager, !onNext)
  const [selected, setSelected] = useState<LocalModelCategory[]>([])
  const active = status?.active
  const verifying = active?.projector === 'verify'
  const pending = selected.filter(id => !status?.installed[id])
  const total = pending.reduce((sum, id) => sum + (status?.downloadBytes[id] ?? 0), 0)
  const installed = status && models.every(([id]) => status.installed[id])
  const finished = !!selected.length && !pending.length && !active && !busy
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
    {active.total > 0 && <p>{size(active.received, !!active.projector)} / {size(active.total, !!active.projector)}</p>}
  </>
  const body = <>
    <h2 id="chat-models-title">{title}</h2>
    {!status && !error && <div role="status">Checking local chat models and vision projectors…</div>}
    {active && !active.projector ? progress : finished && onNext ? (
      <p role="status">Installation complete. Select a model in a new chat. Redstein loads it when you send a message.</p>
    ) : status && <>
      <p>Redstein reuses matching library files and verifies new downloads from Hugging Face. Select a model in a new chat to load it on your first message.</p>
      <div className="chat-model-choices">
        {models.map(([id, name, detail]) => (
          <label key={id}>
            <input type="checkbox" aria-label={name} aria-describedby={'chat-model-' + id}
              disabled={busy || !!active || status.installed[id]} checked={selected.includes(id) || status.installed[id]}
              onChange={() => setSelected(current => current.includes(id)
                ? current.filter(item => item !== id) : [...current, id])} />
            <span><strong>{name}</strong><small id={'chat-model-' + id}>{detail}</small></span>
            <span>{status.installed[id] ? 'Available' : size(status.downloadBytes[id])}</span>
          </label>
        ))}
      </div>
      {!installed && <div className="chat-model-total"><span>Maximum download</span><strong>{size(total)}</strong></div>}
      <p>Sending a message with Redstein Uncensored permanently limits that chat to local models.</p>
    </>}
    {status && <div className="chat-model-folder">
      <strong>Download folder</strong>
      <p>{status.directory}{active?.projector && '\\vision'}</p>
    </div>}
    {active?.projector && <div className="chat-projectors">{progress}</div>}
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
            onClick={() => void run(() => manager.install(pending.length === 2 ? 'all' : pending[0]))}>Install selected</button>}
        </>}
    </footer>
    {!onNext && status && !active && <VisionProjectors status={status} busy={busy}
      onInstall={id => void run(() => manager.installProjector(id))}
      onVerify={id => void run(() => manager.verifyProjector(id))} />}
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
