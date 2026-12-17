import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Attachment } from '../bridge/attachments'
import type { Project, ProjectContext } from '../bridge/projects'
import { attachmentLimit, combineAttachments } from '../components/chat/attachmentFiles'
import { sizeLabel } from '../components/chat/Attachments'
import { ProjectContextDialog } from './ProjectContextDialog'
import './ProjectContextBar.css'

type BarProps = {
  project: Project
  disabled: boolean
  attachments: Attachment[]
  onAdd: (instructions: string, files: Attachment[]) => void
}

function ContextPicker({ project, context, attachments, onAdd, onClose }: Omit<BarProps, 'disabled'> & {
  context: ProjectContext
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [instructions, setInstructions] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const files = context.files.filter(file => selected.includes(file.id))
  const limit = attachmentLimit([...attachments, ...files])

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  async function add() {
    setBusy(true)
    setError('')
    try {
      const additions = await Promise.all(files.map(async file => {
        const result = await window.desktopChats.projectFile(project.id, file.id)
        if ('error' in result) throw new Error(result.error)
        return result
      }))
      const combined = combineAttachments(attachments, additions)
      if (dialog.current?.open) onAdd(instructions ? context.instructions : '', combined)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not add the selected files.')
      setBusy(false)
    }
  }

  return createPortal(
    <dialog ref={dialog} className="chat-dialog context-picker" aria-labelledby="context-picker-title"
      onCancel={event => { event.preventDefault(); onClose() }}>
      <h2 id="context-picker-title">Add project context</h2>
      <p>Choose what to copy from {project.name} into this draft. Sending shares your message and attachments with OpenAI.</p>
      <div className="context-choices">
        {context.instructions && (
          <label>
            <input type="checkbox" aria-label="Project instructions" disabled={busy} checked={instructions}
              onChange={event => setInstructions(event.target.checked)} />
            <span>Project instructions<small>{context.instructions}</small></span>
          </label>
        )}
        {context.files.map(file => (
          <label key={file.id}>
            <input type="checkbox" aria-label={file.name} disabled={busy} checked={selected.includes(file.id)}
              onChange={event => {
                setError('')
                setSelected(event.target.checked ? [...selected, file.id] : selected.filter(id => id !== file.id))
              }} />
            <span>{file.name}</span>
            <small>{sizeLabel(file.size)}</small>
          </label>
        ))}
      </div>
      {(limit || error) && <p role="alert">{limit || error}</p>}
      <footer>
        <button type="button" onClick={onClose}>Cancel</button>
        <button type="button" disabled={busy || !!limit || (!instructions && !files.length)}
          onClick={() => void add()}>{busy ? 'Adding…' : 'Add to message'}</button>
      </footer>
    </dialog>, document.body
  )
}

export function ProjectContextBar({ project, disabled, attachments, onAdd }: BarProps) {
  const [context, setContext] = useState<ProjectContext>()
  const [mode, setMode] = useState<'manage' | 'choose' | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const result = await window.desktopChats.projectContext(project.id)
        if ('error' in result) throw new Error(result.error)
        if (!cancelled) setContext(result)
      } catch (failure) {
        if (!cancelled) setError(failure instanceof Error ? failure.message : 'Could not load project context.')
      }
    }
    void load()
    return () => { cancelled = true }
  }, [project.id, reload])

  const count = context?.files.length ?? 0
  const summary = [context?.instructions && 'Instructions', count ? `${count} file${count === 1 ? '' : 's'}` : '']
    .filter(Boolean).join(' · ')
  return (
    <div className="project-context-bar">
      <button type="button" disabled={!context || disabled} onClick={() => setMode('manage')} aria-haspopup="dialog">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor"
          strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 5a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 8h16" />
        </svg>
        Project context
      </button>
      {error && <button type="button" title={error} onClick={() => { setError(''); setReload(n => n + 1) }}>Retry loading</button>}
      {summary && <button type="button" aria-label="Use project context" aria-haspopup="dialog"
        title="Add project context to this draft" disabled={disabled} onClick={() => setMode('choose')}>
        <span aria-hidden="true">+</span> {summary}
      </button>}
      {mode === 'manage' && context && <ProjectContextDialog project={project} context={context}
        onClose={() => setMode(null)} onChange={setContext} />}
      {mode === 'choose' && context && <ContextPicker project={project} context={context} attachments={attachments}
        onClose={() => setMode(null)} onAdd={(instructions, files) => {
          setMode(null)
          onAdd(instructions, files)
        }} />}
    </div>
  )
}
