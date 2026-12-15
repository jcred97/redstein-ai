import { useLayoutEffect, useRef } from 'react'
import './DeleteChatDialog.css'

type DeleteChatDialogProps = {
  title: string
  busy: boolean
  error: string
  onCancel: () => void
  onConfirm: () => void
}

export function DeleteChatDialog({ title, busy, error, onCancel, onConfirm }: DeleteChatDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    cancel.current?.focus()
    return () => modal.close()
  }, [])

  return (
    <dialog ref={dialog} className="chat-dialog delete-chat-dialog" aria-labelledby="delete-heading"
      aria-describedby="delete-description" onCancel={event => {
        event.preventDefault()
        if (!busy) onCancel()
      }}>
      <h2 id="delete-heading">Delete chat?</h2>
      <button className="dialog-close" type="button" aria-label="Close" disabled={busy} onClick={onCancel}>×</button>
      <p id="delete-description">This will permanently delete “{title}”. This can’t be undone.</p>
      {error && <p role="alert">{error}</p>}
      <footer>
        <button ref={cancel} type="button" disabled={busy} onClick={onCancel}>Cancel</button>
        <button className="confirm-delete" type="button" disabled={busy} onClick={onConfirm}>
          {busy ? 'Deleting…' : 'Delete chat'}
        </button>
      </footer>
    </dialog>
  )
}
