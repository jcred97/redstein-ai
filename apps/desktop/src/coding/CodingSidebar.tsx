export function CodingSidebar({ open }: { open: boolean }) {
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
        <button type="button" disabled aria-label="New project" title="New project">
          <span aria-hidden="true">{'\uE710'}</span>
        </button>
      </div>
    </nav>
  )
}
