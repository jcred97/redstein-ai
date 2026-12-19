import { useRef, useState } from 'react'
import type { Project } from '../bridge/projects'

type CodingSidebarProps = {
  open: boolean
  projects: Project[]
  loading: boolean
  error: string
  onRetry: () => void
  onCreate: () => void
  selectedId: string | null
  onSelect: (id: string) => void
  onNewChat: (projectId: string | null) => void
}

export function CodingSidebar({
  open, projects, loading, error, onRetry, onCreate, selectedId, onSelect, onNewChat,
}: CodingSidebarProps) {
  const searchButton = useRef<HTMLButtonElement>(null)
  const [filter, setFilter] = useState<string | null>(null)
  const query = filter?.trim().toLowerCase()
  const visible = query ? projects.filter(project => project.name.toLowerCase().includes(query)) : projects

  return (
    <nav className={open ? 'coding-sidebar' : 'coding-sidebar collapsed'} aria-label="Coding sidebar">
      <div className="coding-sidebar-header">
        <strong>Coding</strong>
        <button type="button" ref={searchButton} aria-label="Search projects" title="Search projects"
          aria-expanded={filter !== null} onClick={() => setFilter(filter === null ? '' : null)}>
          <span aria-hidden="true">{'\uE721'}</span>
        </button>
      </div>
      <button type="button" className="coding-new-chat" onClick={() => onNewChat(null)}>
        <span aria-hidden="true">{'\uE70F'}</span>
        New chat
      </button>
      <div className="coding-projects-header">
        <strong>Projects</strong>
        <button type="button" onClick={onCreate} aria-label="New project" title="New project">
          <span aria-hidden="true">{'\uE710'}</span>
        </button>
      </div>
      {filter !== null && (
        <input type="search" className="coding-project-filter" autoFocus aria-label="Filter projects"
          placeholder="Filter projects" value={filter} onChange={event => setFilter(event.target.value)}
          onKeyDown={event => {
            if (event.key !== 'Escape') return
            event.preventDefault()
            setFilter(null)
            searchButton.current?.focus()
          }} />
      )}
      <div className="coding-projects">
        {loading && !projects.length && <p role="status">Loading projects…</p>}
        {error && (
          <div role="alert">
            <p>{error}</p>
            <button type="button" onClick={onRetry}>Retry</button>
          </div>
        )}
        {!loading && !error && !projects.length && <p>No Coding projects yet.</p>}
        {!loading && !error && !!projects.length && !visible.length && <p role="status">No matching projects.</p>}
        {!!visible.length && (
          <ul aria-label="Coding projects">
            {visible.map(project => (
              <li key={project.id}>
                <button type="button" className="coding-project-name" title={project.name}
                  aria-pressed={selectedId === project.id} onClick={() => onSelect(project.id)}>
                  <span aria-hidden="true">{'\uE8B7'}</span>
                  <span>{project.name}</span>
                </button>
                <button type="button" aria-label={`New chat in ${project.name}`} title={`New chat in ${project.name}`}
                  onClick={() => onNewChat(project.id)}>
                  <span aria-hidden="true">{'\uE70F'}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </nav>
  )
}
