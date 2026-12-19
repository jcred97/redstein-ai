import type { Project } from '../bridge/projects'

type CodingSidebarProps = {
  open: boolean
  projects: Project[]
  loading: boolean
  error: string
  onRetry: () => void
  onCreate: () => void
}

export function CodingSidebar({ open, projects, loading, error, onRetry, onCreate }: CodingSidebarProps) {
  return (
    <nav className={open ? 'coding-sidebar' : 'coding-sidebar collapsed'} aria-label="Coding sidebar">
      <div className="coding-sidebar-header">
        <strong>Coding</strong>
        <button type="button" disabled aria-label="Search projects" title="Search projects">
          <span aria-hidden="true">{'\uE721'}</span>
        </button>
      </div>
      <button type="button" className="coding-new-chat" disabled>
        <span aria-hidden="true">{'\uE70F'}</span>
        New chat
      </button>
      <div className="coding-projects-header">
        <strong>Projects</strong>
        <button type="button" onClick={onCreate} aria-label="New project" title="New project">
          <span aria-hidden="true">{'\uE710'}</span>
        </button>
      </div>
      <div className="coding-projects">
        {loading && !projects.length && <p role="status">Loading projects…</p>}
        {error && (
          <div role="alert">
            <p>{error}</p>
            <button type="button" onClick={onRetry}>Retry</button>
          </div>
        )}
        {!loading && !error && !projects.length && <p>No Coding projects yet.</p>}
        {!!projects.length && (
          <ul aria-label="Coding projects">
            {projects.map(project => (
              <li key={project.id} title={project.name}>
                <span aria-hidden="true">{'\uE8B7'}</span>
                <span>{project.name}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </nav>
  )
}
