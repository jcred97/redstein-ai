import { useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Attachment } from '../bridge/attachments'
import type { Project, ProjectContext } from '../bridge/projects'
import { acceptedFiles, addFiles } from '../components/chat/attachmentFiles'
import { AttachmentPreview, FileLabel } from '../components/chat/Attachments'
import './DeleteChatDialog.css'
import './ProjectContextDialog.css'

type ProjectContextDialogProps = {
  project: Project
  context: ProjectContext
  onClose: () => void
  onChange: (context: ProjectContext) => void
}

export function ProjectContextDialog({ project, context, onClose, onChange }: ProjectContextDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const picker = useRef<HTMLInputElement>(null)
  const [instructions, setInstructions] = useState(context.instructions)
  const [preview, setPreview] = useState<Attachment | null>(null)
  const [removing, setRemoving] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const length = Array.from(instructions.trim()).length
  const changed = instructions.trim() !== context.instructions
  const total = context.files.reduce((size, file) => size + file.size, 0)

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  async function run(action: () => Promise<ProjectContext | Attachment | { error: string }>, saving = false) {
    if (busy) return
    setBusy(true)
    setError('')
    setRemoving(null)
    try {
      const result = await action()
      if ('error' in result) throw new Error(result.error)
      if ('data' in result) setPreview(result)
      else {
        onChange(result)
        if (saving) setInstructions(result.instructions)
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not access project context.')
    } finally {
      setBusy(false)
    }
  }

  function upload(files: File[]) {
    if (!files.length) return
    void run(async () => {
      if (context.files.length + files.length > 4) throw new Error('Choose up to four files per project.')
      if (files.reduce((size, file) => size + file.size, total) > 10 * 1024 * 1024) {
        throw new Error('Project files must total 10 MB or less.')
      }
      return window.desktopChats.addProjectFiles(project.id, await addFiles([], files))
    })
  }

  return createPortal(
    <>
      <dialog ref={dialog} className="chat-dialog project-context-dialog" aria-label="Project context"
        aria-describedby="context-description" onCancel={event => {
          event.preventDefault()
          if (!busy) onClose()
        }}>
        <h2>Project context</h2>
        <p className="context-name">{project.name}</p>
        <p id="context-description">Files and instructions stay on this device and are available in every chat in this project. Choose what to share with each message.</p>
        <section>
          <div className="context-heading">
            <label htmlFor="project-instructions">Project instructions</label>
            <span id="instruction-length">{length} / 4000</span>
          </div>
          <textarea id="project-instructions" aria-describedby="instruction-length" aria-invalid={length > 4000}
            placeholder="Describe your goals, preferences or how you want Redstein to respond."
            rows={4} value={instructions} readOnly={busy} onChange={event => setInstructions(event.target.value)} />
        </section>
        <section>
          <div className="context-heading">
            <strong>Project files</strong>
            <input type="file" hidden multiple aria-label="Choose project files" ref={picker} accept={acceptedFiles}
              disabled={busy} onChange={event => {
                upload(Array.from(event.currentTarget.files ?? []))
                event.currentTarget.value = ''
              }} />
            <button type="button" disabled={busy || context.files.length >= 4 || total >= 10 * 1024 * 1024}
              onClick={() => picker.current?.click()}><span aria-hidden="true">+ </span>Add files</button>
          </div>
          <p className="context-limits">{context.files.length} of 4 files · 10 MB total limit</p>
          {context.files.map(file => (
            <div className="context-file" key={file.id}>
              <button className="context-preview" type="button" title={file.name} aria-label={`Preview ${file.name}`}
                disabled={busy} onClick={() => void run(() => window.desktopChats.projectFile(project.id, file.id))}>
                <FileLabel file={file} />
              </button>
              <button type="button" className="context-remove" disabled={busy} aria-label={`Remove ${file.name}`}
                aria-expanded={removing === file.id} onClick={() => setRemoving(removing === file.id ? null : file.id)}>×</button>
              {removing === file.id && <div className="context-confirm">
                <button type="button" onClick={() => setRemoving(null)}>Cancel</button>
                <button type="button" onClick={() => void run(() => window.desktopChats.removeProjectFile(project.id, file.id))}>
                  Remove file
                </button>
              </div>}
            </div>
          ))}
        </section>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>{changed ? 'Discard changes' : 'Done'}</button>
          <button type="button" className="save-instructions" disabled={busy || !changed || length > 4000}
            onClick={() => void run(() => window.desktopChats.saveInstructions(project.id, instructions.trim()), true)}>
            Save instructions
          </button>
        </footer>
      </dialog>
      {preview && <AttachmentPreview file={preview} close={() => setPreview(null)} />}
    </>, document.body
  )
}
