import { useRef } from 'react'
import { Dialog } from '../shared/ui/Dialog'
import { CodingLogoPicker } from './CodingLogo'
import { ProjectTrust } from './ProjectTrust'
import { useCodingProjectEditor, type EditorProps } from './useCodingProjectEditor'
import './EditCodingProject.css'

function FolderIcon({ add = false }: { add?: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round">
      <path d="M2 7V5a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2M2 8h16" />
      <path d={add ? 'M2 7v8a2 2 0 0 0 2 2h6M18 7v4M15 12v7m-3.5-3.5h7' : 'M2 7v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7'} />
    </svg>
  )
}

export function EditCodingProject(props: EditorProps) {
  const input = useRef<HTMLInputElement>(null)
  const editor = useCodingProjectEditor(props)
  const { busy, ready, paths, run, cancel, creating } = editor

  if (editor.confirming && props.project) return (
    <Dialog key="remove" className="delete-dialog" aria-labelledby="remove-title" busy={busy} onCancel={cancel}>
      <h2 id="remove-title">Remove local project?</h2>
      <p>Remove “{props.project.name}” and its settings from Redstein? Your folders and files will stay on disk.</p>
      {props.protectedProject && <p role="alert">Finish the active reply or clear this project’s draft before removing it.</p>}
      {editor.error && <p role="alert">{editor.error}</p>}
      <footer>
        <button type="button" disabled={busy} onClick={cancel}>Cancel</button>
        {!ready && !editor.loading && <button type="button" onClick={editor.retry}>Retry</button>}
        <button type="button" className="confirm-delete" disabled={busy || !ready || props.protectedProject}
          onClick={() => void run('remove')}>Remove project</button>
      </footer>
    </Dialog>
  )

  return (
    <Dialog className="coding-edit" aria-labelledby="edit-title" initialFocus={input} busy={busy} onCancel={cancel}>
      <form onSubmit={event => { event.preventDefault(); void run('save') }}>
        <h2 id="edit-title">{creating ? 'Create project' : 'Edit project'}</h2>
        <button type="button" className="dialog-close" aria-label="Close" disabled={busy} onClick={cancel}>×</button>
        <div className="coding-edit-name">
          <CodingLogoPicker logo={editor.logo} onChange={editor.changeLogo} disabled={!ready || busy} />
          <input ref={input} aria-label="Project name" placeholder="Project name" value={editor.name} aria-invalid={editor.tooLong}
            readOnly={!ready || busy} onChange={event => editor.changeName(event.target.value)} />
        </div>
        {editor.tooLong && <p role="alert">Use at most 80 characters.</p>}
        <h3 id="folders-heading">Source folders</h3>
        <div className="coding-folders" role="group" aria-labelledby="folders-heading">
          {paths.map((path, index) => {
            const name = path.split('\\').at(-1)
            return (
              <div className="coding-folder" key={path}>
                <FolderIcon />
                <bdi title={path}>{name}</bdi>
                {index === 0 ? <span className="coding-primary">Primary</span> :
                  <button className="coding-promote" type="button" disabled={busy} aria-label={`Make ${name} primary`}
                    onClick={() => editor.updatePaths([path, ...paths.filter(item => item !== path)])}>Make primary</button>}
                <button type="button" className="coding-unlink" title={`Remove ${path}`} aria-label={`Remove ${name}`}
                  disabled={busy} onClick={() => editor.updatePaths(paths.filter(item => item !== path))}>×</button>
              </div>
            )
          })}
          {creating && !paths.length ? (
            <div className="coding-empty-folders">
              <span>Add a folder on this computer</span>
              <button type="button" aria-label="Add folder" disabled={busy} onClick={() => void run('add')}>
                <FolderIcon add />Add
              </button>
            </div>
          ) : editor.loading ? <p role="status">Loading folders…</p> : ready ?
            <button type="button" className="coding-folder" disabled={busy} onClick={() => void run('add')}>
              <FolderIcon add />Add folder
            </button> :
            <button type="button" className="coding-folder" onClick={editor.retry}>Retry</button>}
        </div>
        {props.project && ready && <ProjectTrust key={props.project.id} projectId={props.project.id} busy={busy} />}
        {editor.error && <p role="alert">{editor.error}</p>}
        <footer>
          {!creating && <button type="button" className="coding-remove" disabled={busy || !ready} onClick={editor.confirmRemoval}>Remove local project</button>}
          <button type="button" disabled={busy} onClick={cancel}>Cancel</button>
          <button type="submit" disabled={!editor.canSave}>{creating ? 'Create project' : 'Save'}</button>
        </footer>
      </form>
    </Dialog>
  )
}
