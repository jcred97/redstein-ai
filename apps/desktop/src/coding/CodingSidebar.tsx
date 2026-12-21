import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ChatSummary } from '../bridge/chat'
import { DeleteChatDialog } from '../chat/history/DeleteChatDialog'
import { RenameChatDialog } from '../chat/history/RenameChatDialog'
import { CodingChatRow } from './CodingChatRow'
import type { useCodingHistory } from './useCodingHistory'
import type { Project, ProjectOrganization } from '../bridge/projects'
import { CodingProjectMenu } from './CodingProjectMenu'
import { CodingLogo } from './CodingLogo'
import { ProjectActionDialog } from './ProjectActionDialog'
import type { useCodingProjects } from './useCodingProjects'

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
  onRemove: (project: Project) => void
  onOrganize: ReturnType<typeof useCodingProjects>['organize']
  selectedId: string | null
  onSelect: (id: string) => void
  onNewChat: (projectId: string | null) => void
}

function groupProjects(projects: Project[], sections: string[], query: string) {
  const pinned: Project[] = []
  const ungrouped: Project[] = []
  const bySection = new Map(sections.map(name => [name, [] as Project[]]))
  for (const project of projects) {
    if (!project.name.toLowerCase().includes(query) && !project.section?.toLowerCase().includes(query)) continue
    if (project.pinned) pinned.push(project)
    else if (project.section) bySection.get(project.section)?.push(project)
    else ungrouped.push(project)
  }
  const groups = [
    { label: 'Pinned', entries: pinned },
    { label: pinned.length ? 'No section' : '', entries: ungrouped },
    ...Array.from(bySection, ([label, entries]) => ({ label, entries })),
  ]
  return groups.flatMap(({ label, entries }) => entries.map((project, index) => ({
    project, heading: index === 0 ? label : '',
  })))
}

export function CodingSidebar({
  history, open, busy, bound, projects, loading, error, onRetry, onCreate, onSettings, onRemove, onOrganize,
  selectedId, onSelect, onNewChat,
}: CodingSidebarProps) {
  const searchButton = useRef<HTMLButtonElement>(null)
  const [filter, setFilter] = useState<string | null>(null)
  const [view, setView] = useState('projects')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})
  const [action, setAction] = useState<{ kind: 'section' | 'archive'; project: Project } | null>(null)
  const [chatAction, setChatAction] = useState<{ kind: 'rename' | 'delete'; chat: ChatSummary } | null>(null)
  const [actionError, setActionError] = useState('')
  const [notice, setNotice] = useState('')
  const grouped = view === 'projects'
  const words = filter?.trim().toLocaleLowerCase().split(/\s+/) ?? []
  const items = view === 'drafts' ? history.drafts : history.chats.filter(chat => !!chat.archived === (view === 'archived'))
  const matches = grouped ? [] : items.filter(chat => words.every(word => chat.title.toLocaleLowerCase().includes(word)))
  const query = filter?.trim().toLowerCase()
  const sections = [...new Set(projects.flatMap(project => project.section ? [project.section] : []))]
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
  const visible = groupProjects(projects, sections, query ?? '')

  function organize(id: string, change: ProjectOrganization) {
    setActionError('')
    setNotice('')
    void onOrganize(id, change).catch((failure: Error) => setActionError(failure.message))
  }

  function showDialog(kind: 'rename' | 'delete', chat: ChatSummary) {
    history.clearError()
    setChatAction({ kind, chat })
  }

  function closeDialog() {
    history.clearError()
    setChatAction(null)
  }

  async function copyTitle(title: string) {
    setActionError('')
    try {
      await navigator.clipboard.writeText(title)
    } catch {
      setActionError('Could not copy the chat title.')
    }
  }

  async function moveChat(chat: ChatSummary, project: Project) {
    if (await history.move(chat, project.id)) {
      setCollapsed(previous => ({ ...previous, [project.id]: false }))
    }
  }

  function chatRows(chats: ChatSummary[]) {
    return chats.map(chat => grouped && history.savedIds.has(chat.id) ? (
      <CodingChatRow key={chat.id} chat={chat} projects={projects}
        current={history.current.id === chat.id} busy={!!history.retained[chat.id]?.busy}
        disabled={!!history.updating}
        onOpen={() => void history.open(chat)} onPin={() => void history.togglePin(chat)}
        onRename={() => showDialog('rename', chat)} onCopy={() => void copyTitle(chat.title)}
        onMove={project => void moveChat(chat, project)} onArchive={() => void history.toggleArchive(chat)}
        onDelete={() => showDialog('delete', chat)} />
    ) : (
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
    <nav id="coding-sidebar" className={open ? 'coding-sidebar' : 'coding-sidebar collapsed'} aria-label="Coding sidebar">
      <div className="coding-projects-header">
        <strong>Projects</strong>
        <button type="button" ref={searchButton} aria-label="Search projects" title="Search projects"
          aria-expanded={filter !== null} onClick={() => {
            setView('projects')
            setFilter(filter === null ? '' : null)
          }}>
          <span aria-hidden="true">{'\uE721'}</span>
        </button>
        <button type="button" onClick={onCreate} aria-label="New project" title="New project">
          <span aria-hidden="true">{'\uE710'}</span>
        </button>
      </div>
      {filter !== null && (
        <div className="coding-search">
          <select aria-label="Search in" value={view} onChange={event => setView(event.target.value)}>
            <option value="projects">Projects</option>
            <option value="recent">Recents</option>
            <option value="archived">Archived</option>
            <option value="drafts">Drafts{history.drafts.length ? ' (' + history.drafts.length + ')' : ''}</option>
          </select>
          <input type="search" className="coding-project-filter" autoFocus
            aria-label={grouped ? 'Filter projects' : 'Search chats'}
            placeholder={grouped ? 'Filter projects' : 'Filter by title'} value={filter}
            onChange={event => setFilter(event.target.value)}
            onKeyDown={event => {
              if (event.key !== 'Escape') return
              event.preventDefault()
              setView('projects')
              setFilter(null)
              searchButton.current?.focus()
            }} />
        </div>
      )}
      {action && <ProjectActionDialog {...action} sections={sections} close={() => setAction(null)}
        onConfirm={async section => {
          setActionError('')
          setNotice('')
          if (action.kind === 'section') await onOrganize(action.project.id, { section })
          else {
            const count = await history.archiveProject(action.project.id)
            setNotice(count ? `Archived ${count} ${count === 1 ? 'chat' : 'chats'} in ${action.project.name}.`
              : 'No saved chats to archive.')
          }
        }} />}
      {chatAction && createPortal(chatAction.kind === 'rename'
        ? <RenameChatDialog title={chatAction.chat.title} busy={!!history.updating} error={history.error}
            onCancel={closeDialog} onConfirm={async title => {
              if (await history.rename(chatAction.chat, title)) closeDialog()
            }} />
        : <DeleteChatDialog title={chatAction.chat.title} busy={!!history.updating} error={history.error}
            onCancel={closeDialog} onConfirm={async () => {
              if (await history.deleteChat(chatAction.chat)) closeDialog()
            }} />, document.body)}
      {actionError && <div className="coding-history-error" role="alert">{actionError}</div>}
      {notice && <div className="coding-history-error" role="status">{notice}</div>}
      {!chatAction && history.error && <div className="coding-history-error" role="alert">{history.error}
        <button type="button" onClick={history.retry}>Refresh chats</button>
      </div>}
      {history.opening && <span role="status">Opening chat…</span>}
      {!grouped ? <div className="coding-projects">
        {matches.length ? <ul aria-label="Coding chats">{chatRows(matches)}</ul>
          : <p role="status">{query ? 'No matching chats' : view === 'drafts' ? 'No drafts' :
            view === 'archived' ? 'No archived chats' : 'No recent chats'}</p>}
      </div> : <div className="coding-projects">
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
            {visible.map(({ project, heading }) => {
              const children = items.filter(chat => chat.projectId === project.id)
                .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
              const expanded = !collapsed[project.id]
              return (
                <li key={project.id}>
                  {heading && <h3 className="coding-section">{heading}</h3>}
                  <div className="coding-project-row">
                    {!!children.length && <button type="button" className="coding-toggle" aria-expanded={expanded}
                      aria-label={(expanded ? 'Collapse ' : 'Expand ') + project.name}
                      onClick={() => setCollapsed(previous => ({ ...previous, [project.id]: expanded }))}>
                      <span aria-hidden="true">{expanded ? '\uE70D' : '\uE76C'}</span>
                    </button>}
                    <button type="button" className="coding-project-name" title={project.name}
                      disabled={busy || bound} aria-pressed={selectedId === project.id} onClick={() => onSelect(project.id)}>
                      <CodingLogo logo={project.logo} />
                      <span>{project.name}{project.pinned && project.section && <small aria-hidden="true"> · {project.section}</small>}</span>
                    </button>
                    <div className="coding-project-actions">
                      <CodingProjectMenu project={project} sections={sections}
                        onPin={() => organize(project.id, { pinned: !project.pinned })}
                        onSettings={() => onSettings(project)}
                        onSection={section => organize(project.id, { section })}
                        onNewSection={() => setAction({ kind: 'section', project })}
                        onArchive={() => setAction({ kind: 'archive', project })}
                        onRemove={() => onRemove(project)} />
                      <button type="button" title="New chat" aria-label={`New chat for ${project.name}`}
                        disabled={busy} onClick={() => onNewChat(project.id)}>
                        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor"
                          strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M9 4H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-4M8 12l1-3 7-7 2 2-7 7-3 1Z" />
                        </svg>
                      </button>
                    </div>
                  </div>
                  {!!children.length && expanded && <ul aria-label={project.name + ' chats'}>{chatRows(children)}</ul>}
                </li>
              )
            })}
          </ul>
        )}
      </div>}
    </nav>
  )
}
