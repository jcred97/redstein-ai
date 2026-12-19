import { useLayoutEffect, useRef, useState } from 'react'
import { Dialog } from '../../shared/ui/Dialog'
import { exportChat, type ExportFormat } from './exportChat'
import './ExportChatDialog.css'

export type ExportTarget = Parameters<typeof exportChat>[0]

const formats: { id: ExportFormat; label: string }[] = [
  { id: 'docx', label: 'Word' },
  { id: 'pdf', label: 'PDF' },
  { id: 'md', label: 'Markdown' },
]

export function ExportChatDialog({ target, onClose }: { target: ExportTarget; onClose: () => void }) {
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
      await exportChat(target, format, controller.signal)
      if (!controller.signal.aborted) onClose()
    } catch (failure) {
      if (controller.signal.aborted) return
      const reason = failure instanceof Error && failure.message ? failure.message : 'Could not prepare the file.'
      setError(reason + ' Retry or choose another format.')
      setBusy(false)
    }
  }

  return (
    <Dialog className="export-chat-dialog" aria-labelledby="export-heading"
      aria-describedby="export-summary" busy={busy} onCancel={onClose}>
      <h2 id="export-heading">{'chat' in target ? 'Export chat' : 'Export reply'}</h2>
      <p id="export-summary">{'chat' in target
        ? `Save all messages from “${target.chat.title}” locally. Attachments are listed by name.`
        : 'Save only this reply to your device.'}</p>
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
