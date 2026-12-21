import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Project } from '../bridge/projects'
import { Dialog } from '../shared/ui/Dialog'

export function ProjectActionDialog({ kind, project, sections, close, onConfirm }: {
  kind: 'archive' | 'section'
  project: Project
  sections: string[]
  close: () => void
  onConfirm: (section: string) => Promise<void>
}) {
  const input = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const archive = kind === 'archive'
  const section = value.trim()
  const duplicate = sections.some(name => name.toLowerCase() === section.toLowerCase())
  const tooLong = Array.from(section).length > 80
  const valid = archive || (!!section && !duplicate && !tooLong)

  async function submit() {
    if (busy || !valid) return
    setBusy(true)
    try {
      await onConfirm(section)
      close()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not update this project.')
      setBusy(false)
    }
  }

  return createPortal(
    <Dialog className="name-dialog" aria-labelledby="project-action" initialFocus={input} busy={busy} onCancel={close}>
      <form onSubmit={event => { event.preventDefault(); void submit() }}>
        <h2 id="project-action">{archive ? 'Archive chats?' : 'New section'}</h2>
        {archive ? <p>Archive all saved chats in “{project.name}”? You can find them under Archived. Drafts stay in place.</p> :
          <>
            <p>Move “{project.name}” to a new section.</p>
            <input ref={input} aria-label="Section name" placeholder="Section name" value={value} readOnly={busy}
              onChange={event => { setValue(event.target.value); setError('') }} />
            {duplicate && <p role="alert">Choose the existing section from Move to section.</p>}
            {tooLong && <p role="alert">Use at most 80 characters.</p>}
          </>}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={close}>Cancel</button>
          <button type="submit" className="confirm-rename" disabled={busy || !valid}>
            {archive ? 'Archive chats' : 'Create and move'}
          </button>
        </footer>
      </form>
    </Dialog>, document.body
  )
}
