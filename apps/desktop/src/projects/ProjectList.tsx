import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Dialog } from '../shared/ui/Dialog'
import type { Project } from '../bridge/projects'
import '../shared/ui/ActionMenu.css'
import './ProjectList.css'

export type ProjectListProps = {
  projects: Project[]
  projectId: string | null
  onSelectProject: (id: string | null) => void
  onCreateProject: (name: string) => Promise<void>
  onRenameProject: (id: string, name: string) => Promise<void>
  onDeleteProject: (id: string) => Promise<void>
  disabled: boolean
}

type ProjectAction = { kind: 'create' } | { kind: 'rename' | 'delete'; project: Project }
type ProjectDialogAction = ProjectAction | { kind: 'edit'; project: Project }

export function ProjectDialog({ action, close, confirm }: {
  action: ProjectDialogAction
  close: () => void
  confirm: (name: string) => Promise<void>
}) {
  const input = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState(action.kind === 'create' ? '' : action.project.name)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const deleting = action.kind === 'delete'
  const editing = action.kind === 'edit'
  const title = { create: 'New project', edit: 'Edit project', rename: 'Rename project', delete: 'Delete project?' }[action.kind]
  const dialogClass = editing ? 'name-dialog edit-project-dialog' : deleting ? 'delete-dialog' : 'name-dialog'
  const label = deleting ? 'Delete project' : action.kind === 'create' ? 'Create project' : 'Save'
  const length = Array.from(value.trim()).length
  const valid = deleting || (length > 0 && length <= 80 && (!editing || value.trim() !== action.project.name))

  async function submit() {
    if (busy || !valid) return
    setBusy(true)
    try {
      await confirm(value.trim())
      close()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not update projects.')
      setBusy(false)
    }
  }

  const nameInput = (
    <input ref={input} aria-label="Project name" placeholder="Project name" aria-describedby="project-length"
      value={value} readOnly={busy} aria-invalid={length > 80}
      onChange={event => { setValue(event.target.value); setError('') }} />
  )

  return createPortal(
    <Dialog className={dialogClass} aria-labelledby="project-heading"
      aria-describedby={deleting ? 'project-description' : undefined}
      initialFocus={input} busy={busy} onCancel={close}>
      <form onSubmit={event => { event.preventDefault(); void submit() }}>
        <h2 id="project-heading">{title}</h2>
        {editing && <button type="button" className="dialog-close" aria-label="Close" disabled={busy}
          onClick={close}>×</button>}
        {deleting ? (
          <p id="project-description">Deleting “{action.project.name}” removes its Canvas documents, project files and instructions. Chats and their sent attachments stay in All chats.</p>
        ) : (
          <>
            {editing ? <label><span aria-hidden="true">{'\uE8B7'}</span>{nameInput}</label> : nameInput}
            <p id="project-length" className="name-length">{length} / 80</p>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={close}>Cancel</button>
          <button className={deleting ? 'confirm-delete' : 'confirm-rename'} type="submit" disabled={busy || !valid}>
            {busy ? (deleting ? 'Deleting…' : 'Saving…') : label}
          </button>
        </footer>
      </form>
    </Dialog>, document.body
  )
}

export function ProjectList({ projects, projectId, onSelectProject, onCreateProject, onRenameProject,
  onDeleteProject, disabled }: ProjectListProps) {
  const [action, setAction] = useState<ProjectAction | null>(null)
  const [target, setTarget] = useState<Project | null>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const selected = projects.find(project => project.id === projectId)
  const selectedRow = useRef<HTMLButtonElement>(null)

  useLayoutEffect(() => {
    selectedRow.current?.scrollIntoView?.({ block: 'nearest' })
  }, [selected, projects])

  function options(project: Project, compact = false) {
    return <button type="button" className="chat-more" disabled={disabled} title="Project options"
      aria-label={compact ? 'Selected project options' : `Project options for ${project.name}`}
      popoverTarget={menuId} onClick={() => setTarget(project)}>…</button>
  }

  function manage(kind: 'rename' | 'delete') {
    menu.current?.hidePopover()
    if (target) setAction({ kind, project: target })
    setTarget(null)
  }

  return (
    <section className="project-list" aria-label="Projects">
      <div className="project-heading">
        <strong>Projects</strong>
        {selected && <button type="button" className="all-projects" disabled={disabled}
          onClick={() => onSelectProject(null)}>All projects</button>}
        <div className="compact-projects">
          <select aria-label="Filter by project" disabled={disabled || !projects.length} value={selected?.id ?? ''}
            onChange={event => onSelectProject(event.target.value || null)}>
            <option value="">{projects.length ? 'All projects' : 'Projects'}</option>
            {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          </select>
          {selected && options(selected, true)}
        </div>
        <button type="button" className="new-project" title="New project" aria-label="New project"
          disabled={disabled} onClick={() => setAction({ kind: 'create' })}>+</button>
      </div>
      {!!projects.length && <div className="project-rows">
        {projects.map(project => (
          <div className="project-row" key={project.id}>
            <button type="button" className="project-name" aria-pressed={project.id === projectId}
              ref={project.id === projectId ? selectedRow : undefined}
              disabled={disabled} title={project.name} onClick={() => onSelectProject(project.id === projectId ? null : project.id)}>
              <svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor"
                strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                <path d="M2 5a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 8h16" />
              </svg>
              <span>{project.name}</span>
            </button>
            {options(project)}
          </div>
        ))}
      </div>}
      <div id={menuId} ref={menu} className="chat-menu" popover="auto" role="group" aria-label="Project actions">
        {target && <>
          <button type="button" disabled={disabled} onClick={() => manage('rename')}>Rename project</button>
          <hr />
          <button type="button" disabled={disabled} onClick={() => manage('delete')}>Delete project</button>
        </>}
      </div>
      {action && <ProjectDialog action={action} close={() => setAction(null)} confirm={name => {
        if (action.kind === 'create') return onCreateProject(name)
        if (action.kind === 'rename') return onRenameProject(action.project.id, name)
        return onDeleteProject(action.project.id)
      }} />}
    </section>
  )
}
