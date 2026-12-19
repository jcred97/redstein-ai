import { useId, useRef, useState } from 'react'
import type { ChatSummary } from '../bridge/chat'
import type { useCodingHistory } from './useCodingHistory'
import type { Project } from '../bridge/projects'
import '../shared/ui/ActionMenu.css'

type CodingSidebarProps = {
  history: ReturnType<typeof useCodingHistory>
  open: boolean
  busy: boolean
  bound: boolean
  projects: Project[]
  loading: boolean
  error: string
  onRetry: () => void
  onCreate: () => void
  onSettings: (project: Project) => void
  selectedId: string | null
  onSelect: (id: string) => void
  onNewChat: (projectId: string | null) => void
}

export function CodingSidebar({
  history, open, busy, bound, projects, loading, error, onRetry, onCreate, onSettings, selectedId, onSelect, onNewChat,
}: CodingSidebarProps) {
  const searchButton = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const menuId = useId()
  const [target, setTarget] = useState<Project | null>(null)
  const [filter, setFilter] = useState<string | null>(null)
  const [view, setView] = useState('projects')
  const [search, setSearch] = useState<string | null>(null)
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const words = search?.trim().toLocaleLowerCase().split(/\s+/) ?? []
  const items = view === 'drafts' ? history.drafts : history.chats.filter(chat => !!chat.archived === (view === 'archived'))
  const matches = items.filter(chat => words.every(word => chat.title.toLocaleLowerCase().includes(word)))
  const grouped = view === 'projects' && search === null
  const query = filter?.trim().toLowerCase()
  const visible = query ? projects.filter(project => project.name.toLowerCase().includes(query)) : projects

  function chatRows(chats: ChatSummary[]) {
    return chats.map(chat => (
      <li key={chat.id}>
        <button type="button" className="coding-chat-name" aria-current={history.current.id === chat.id ? 'page' : undefined}
          aria-label={chat.title} title={chat.title} onClick={() => void history.open(chat)}>
          <span>{chat.title}</span>
          {history.retained[chat.id]?.busy && <span className="chat-spinner" role="status" aria-label="Reply in progress" />}
        </button>
      </li>
    ))
  }

  return (
    <nav className={open ? 'coding-sidebar' : 'coding-sidebar collapsed'} aria-label="Coding sidebar">
      <div className="coding-sidebar-header">
        <strong>Coding</strong>
      </div>
      <button type="button" className="coding-new-chat" disabled={busy} onClick={() => onNewChat(null)}>
        <span aria-hidden="true">{'\uE70F'}</span>
        New chat
      </button>
      <div className="coding-history-tools">
        <select aria-label="Filter chats" value={view} onChange={event => setView(event.target.value)}>
          <option value="projects">By project</option>
          <option value="recent">Recents</option>
          <option value="archived">Archived</option>
          <option value="drafts">Drafts{history.drafts.length ? ' (' + history.drafts.length + ')' : ''}</option>
        </select>
        <button type="button" aria-label="Search chats" title="Search chats" aria-expanded={search !== null}
          onClick={() => setSearch(search === null ? '' : null)}><span aria-hidden="true">{'\uE721'}</span></button>
      </div>
      {search !== null && <input type="search" aria-label="Search chats" className="coding-project-filter"
        autoFocus placeholder="Filter by title" value={search} onChange={event => setSearch(event.target.value)}
        onKeyDown={event => { if (event.key === 'Escape') setSearch(null) }} />}
      {history.error && <div className="coding-history-error" role="alert">{history.error}
        <button type="button" onClick={history.retry}>Refresh chats</button>
      </div>}
      {history.opening && <span role="status">Opening chat…</span>}
      {!grouped && <div className="coding-projects coding-history-results">
        {matches.length ? <ul aria-label="Coding chats">{chatRows(matches)}</ul>
          : <p role="status">{search ? 'No matching chats' : view === 'drafts' ? 'No drafts' :
            view === 'archived' ? 'No archived chats' : 'No recent chats'}</p>}
      </div>}
      <div className="coding-projects-header">
        <strong>Projects</strong>
        <button type="button" ref={searchButton} aria-label="Search projects" title="Search projects"
          aria-expanded={filter !== null} onClick={() => setFilter(filter === null ? '' : null)}>
          <span aria-hidden="true">{'\uE721'}</span>
        </button>
        <button type="button" disabled={busy || bound} onClick={onCreate} aria-label="New project" title="New project">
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
            {visible.map(project => {
              const children = grouped ? matches.filter(chat => chat.projectId === project.id) : []
              const expanded = !collapsed[project.id]
              return (
                <li key={project.id}>
                  {!!children.length && <button type="button" className="coding-toggle" aria-expanded={expanded}
                    aria-label={(expanded ? 'Collapse ' : 'Expand ') + project.name}
                    onClick={() => setCollapsed(previous => ({ ...previous, [project.id]: expanded }))}>
                    <span aria-hidden="true">{expanded ? '\uE70D' : '\uE76C'}</span>
                  </button>}
                  <button type="button" className="coding-project-name" title={project.name}
                    disabled={busy || bound} aria-pressed={selectedId === project.id} onClick={() => onSelect(project.id)}>
                    <span aria-hidden="true">{'\uE8B7'}</span>
                    <span>{project.name}</span>
                  </button>
                  <button type="button" className="chat-more" title="Project options"
                    aria-label={`Project options for ${project.name}`} popoverTarget={menuId}
                    onClick={() => setTarget(project)}>…</button>
                  {!!children.length && expanded && <ul aria-label={project.name + ' chats'}>{chatRows(children)}</ul>}
                </li>
              )
            })}
          </ul>
        )}
      </div>
      <div id={menuId} ref={menu} className="chat-menu" popover="auto" role="group" aria-label="Project actions">
        {target && <>
          <button type="button" disabled={busy} onClick={() => {
            menu.current?.hidePopover()
            onNewChat(target.id)
          }}><span aria-hidden="true">{'\uE710'}</span>New chat</button>
          <button type="button" aria-haspopup="dialog" onClick={() => {
            menu.current?.hidePopover()
            onSettings(target)
          }}><span aria-hidden="true">{'\uE713'}</span>Local project settings</button>
        </>}
      </div>
    </nav>
  )
}
