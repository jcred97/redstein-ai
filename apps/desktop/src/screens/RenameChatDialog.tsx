import { useLayoutEffect, useRef, useState } from 'react'
import './DeleteChatDialog.css'
import './RenameChatDialog.css'

type RenameChatDialogProps = {
  title: string
  busy: boolean
  error: string
  onCancel: () => void
  onConfirm: (title: string) => void
}

export function RenameChatDialog({ title, busy, error, onCancel, onConfirm }: RenameChatDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState(title)
  const trimmed = value.trim()
  const length = Array.from(trimmed).length
  const valid = length > 0 && length <= 100

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    input.current?.select()
    return () => modal.close()
  }, [])

  return (
    <dialog ref={dialog} className="chat-dialog rename-chat-dialog" aria-labelledby="rename-heading"
      onCancel={event => {
        event.preventDefault()
        if (!busy) onCancel()
      }}>
      <form onSubmit={event => {
        event.preventDefault()
        if (!busy && valid) onConfirm(trimmed)
      }}>
        <h2 id="rename-heading">Rename chat</h2>
        <input ref={input} aria-label="Chat title" aria-describedby="title-length" aria-invalid={!valid}
          value={value} onChange={event => setValue(event.target.value)} readOnly={busy} />
        <p id="title-length">{length === 0 ? 'Enter a chat title.' : `${length} / 100`}</p>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
          <button className="confirm-rename" type="submit" disabled={busy || !valid}>
            {busy ? 'Saving…' : 'Save'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
