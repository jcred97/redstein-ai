import { useLayoutEffect, useRef, useState } from 'react'
import { Dialog } from '../shared/ui/Dialog'
import type { ExportFormat } from './downloadDocument'
import './ExportDialog.css'

const formats: { id: ExportFormat; label: string }[] = [
  { id: 'docx', label: 'Word' },
  { id: 'pdf', label: 'PDF' },
  { id: 'md', label: 'Markdown' },
]

type ExportProps<T> = {
  target: T
  heading: string
  summary: string
  onExport: (target: T, format: ExportFormat, signal: AbortSignal) => Promise<void>
  onClose: () => void
}

export function ExportDialog<T>({ target, heading, summary, onExport, onClose }: ExportProps<T>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const pending = useRef<AbortController | null>(null)
  useLayoutEffect(() => () => pending.current?.abort(), [target])

  async function download(format: ExportFormat) {
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    try {
      await onExport(target, format, controller.signal)
      if (!controller.signal.aborted) onClose()
    } catch (failure) {
      if (controller.signal.aborted) return
      const reason = failure instanceof Error && failure.message ? failure.message : 'Could not prepare the file.'
      setError(reason + ' Retry or choose another format.')
      setBusy(false)
    }
  }

  return (
    <Dialog className="export-dialog" aria-labelledby="export-heading"
      aria-describedby="export-summary" busy={busy} onCancel={onClose}>
      <h2 id="export-heading">{heading}</h2>
      <p id="export-summary">{summary}</p>
      <div className="export-formats">
        {formats.map(({ id, label }) => (
          <button key={id} type="button" disabled={busy} onClick={() => void download(id)}>
            {label} <span>.{id}</span>
          </button>
        ))}
      </div>
      {error && <p role="alert">{error}</p>}
      <footer>
        {busy && <p role="status">Preparing file…</p>}
        <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
      </footer>
    </Dialog>
  )
}
