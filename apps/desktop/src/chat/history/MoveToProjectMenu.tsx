import { useEffect, useId, useLayoutEffect, useRef } from 'react'
import type { Project } from '../../bridge/projects'

type Props = {
  projects: Project[]
  projectId?: string | null
  open: boolean
  setOpen: (open: boolean) => void
  onMove: (id: string | null) => void
  onCreate: () => void
}

function FolderIcon({ action }: { action?: 'move' | 'add' | 'remove' }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none"
      stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 7V4a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v1H2v8a1 1 0 0 0 1 1h5" />
      {action ? <path d="M18 7v2m-7 5h7" /> : <path d="M18 7v8a1 1 0 0 1-1 1H8" />}
      {action === 'move' && <path d="m15 11 3 3-3 3" />}
      {action === 'add' && <path d="M14.5 10.5v7" />}
    </svg>
  )
}

export function MoveToProjectMenu({ projects, projectId, open, setOpen, onMove, onCreate }: Props) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const focusFirst = useRef(false)
  const timer = useRef<number>(undefined)

  useEffect(() => () => window.clearTimeout(timer.current), [])
  useLayoutEffect(() => {
    if (open && focusFirst.current) panel.current?.querySelector('button')?.focus()
    focusFirst.current = false
  }, [open])

  function reveal(keyboard: boolean) {
    window.clearTimeout(timer.current)
    if (keyboard && open) panel.current?.querySelector('button')?.focus()
    focusFirst.current = keyboard && !open
    setOpen(true)
  }

  return (
    <div className="move-project" onMouseEnter={() => reveal(false)}
      onMouseLeave={() => {
        timer.current = window.setTimeout(() => {
          if (!panel.current?.contains(document.activeElement)) setOpen(false)
        }, 180)
      }}
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={event => {
        if (event.key === 'ArrowRight') {
          event.preventDefault()
          reveal(true)
        } else if (open && (event.key === 'ArrowLeft' || event.key === 'Escape')) {
          event.preventDefault()
          event.stopPropagation()
          setOpen(false)
          trigger.current?.focus()
        } else if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
          event.preventDefault()
          const options = Array.from(panel.current!.querySelectorAll('button'))
          const index = options.indexOf(document.activeElement as HTMLButtonElement)
          const next = event.key === 'ArrowDown' ? index + 1 : Math.max(index, 0) - 1
          options[(next + options.length) % options.length].focus()
        }
      }}>
      <button ref={trigger} type="button" aria-expanded={open} aria-controls={open ? id : undefined}
        onClick={event => reveal(event.detail === 0)}>
        <FolderIcon action="move" />
        Move to project
        <svg className="move-chevron" aria-hidden="true" width="14" height="14" viewBox="0 0 14 14">
          <path d="m5 2 5 5-5 5" stroke="currentColor" strokeWidth="1.5" fill="none" />
        </svg>
      </button>
      {open && (
        <div ref={panel} id={id} className="project-destinations" role="group" aria-label="Move to project">
          {projects.map(project => (
            <button type="button" key={project.id} aria-pressed={project.id === projectId}
              title={project.name} onClick={() => onMove(project.id)}>
              <FolderIcon /><span>{project.name}</span>
              {project.id === projectId && <span aria-hidden="true">✓</span>}
            </button>
          ))}
          {projectId && <button type="button" onClick={() => onMove(null)}><FolderIcon action="remove" />No project</button>}
          {(projects.length > 0 || projectId) && <hr />}
          <button type="button" onClick={onCreate}><FolderIcon action="add" />New project</button>
        </div>
      )}
    </div>
  )
}
