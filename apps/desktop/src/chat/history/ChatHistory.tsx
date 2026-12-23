import { useRef, useState, type ReactNode } from 'react'
import type { ChatChanges, ChatSummary } from '../../bridge/chat'
import { formatChatTime } from '../transcript/chatTime'
import { ChatActions } from './ChatActions'
import type { Project } from '../../bridge/projects'
import './ChatHistory.css'

function updatedTime(chat: ChatSummary) {
  const time = Date.parse(chat.updatedAt ?? '')
  return Number.isFinite(time) ? time : -Infinity
}

function chatTooltip(chat: ChatSummary) {
  const time = formatChatTime(chat.updatedAt)
  return time ? `${chat.title}\nLast updated ${time}` : chat.title
}

type ChatHistoryProps = {
  projectList: ReactNode
  projects: Project[]
  projectId: string | null
  chats: ChatSummary[]
  selectedId: string | null
  busyIds: ReadonlySet<string>
  protectedIds: ReadonlySet<string>
  onNew: () => void
  onOpen: (id: string) => void
  onDelete: (id: string) => void
  onUpdate: (id: string, changes: ChatChanges) => Promise<boolean>
  onRename: (chat: ChatSummary) => void
  onMoveToCoding: (chat: ChatSummary) => void
  onNewProject: (chatId: string) => void
  onExport: (chat: ChatSummary) => void
  disabled: boolean
}

export function ChatHistory({ projectList, projects, projectId, chats, selectedId, busyIds, protectedIds, onNew, onOpen, onDelete, onUpdate, onRename, onMoveToCoding, onNewProject, onExport, disabled }: ChatHistoryProps) {
  const [filter, setFilter] = useState('recent')
  const [search, setSearch] = useState<string | null>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const query = search?.trim().toLocaleLowerCase()
  const words = query ? query.split(/\s+/) : []
  const matches = chats.filter(chat => {
    if (projectId && chat.projectId !== projectId) return false
    const title = chat.title.toLocaleLowerCase()
    return words.every(word => title.includes(word))
  })
  const selected = matches.find(chat => chat.id === selectedId)
  matches.sort((a, b) => updatedTime(b) - updatedTime(a))
  const visibleChats = matches.filter(chat => {
    if (filter === 'all') return true
    if (filter === 'archived') return chat.archived
    return !chat.archived && (filter === 'recent' || chat.pinned)
  })

  function chatControl(chat: ChatHistoryProps['chats'][number]) {
    if (busyIds.has(chat.id)) {
      return <span className="chat-spinner" role="status" aria-label={`Reply in progress for ${chat.title}`} />
    }
    if (disabled || protectedIds.has(chat.id)) return null
    return <ChatActions chat={chat} projects={projects} onDelete={onDelete} onUpdate={onUpdate}
      onRename={onRename} onMoveToCoding={onMoveToCoding} onNewProject={onNewProject} onExport={onExport} />
  }

  return (
    <nav id="chat-history" className="chat-history" aria-label="Chat history">
      <button className="new-chat" type="button" onClick={() => {
        setSearch(null)
        setFilter('recent')
        onNew()
      }} disabled={disabled}>
        <span aria-hidden="true">{'\uE70F'}</span>
        New chat
      </button>
      <button className="search-chats" type="button" aria-label="Search chats" ref={searchButton} aria-expanded={search !== null}
        onClick={() => setSearch(search === null ? '' : null)}>
        <span aria-hidden="true">{'\uE721'}</span>
        <span className="search-label">Search chats</span>
      </button>
      {search !== null && (
        <div className="chat-search" onKeyDown={event => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            setSearch(null)
            searchButton.current?.focus()
          }
        }}>
          <input type="search" aria-label="Search chats" placeholder="Filter by title" autoFocus
            ref={searchInput} value={search} onChange={event => setSearch(event.target.value)} />
          {search && (
            <button type="button" aria-label="Clear search" onClick={() => {
              setSearch('')
              searchInput.current?.focus()
            }}>Ã—</button>
          )}
        </div>
      )}
      {projectList}
      <div className="history-filter">
        <select aria-label="Filter chats" value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="recent">Recents</option>
          <option value="pinned">Pinned</option>
          <option value="archived">Archived</option>
          <option value="all">All chats</option>
        </select>
      </div>
      {query && !visibleChats.length && <p role="status">No matching chats</p>}
      {!query && !visibleChats.length && filter === 'recent' && projectId &&
        <p role="status">No recent chats in this project</p>}
      {!query && !visibleChats.length && filter !== 'recent' && (
        <p role="status">{filter === 'archived' ? 'No archived chats' : filter === 'pinned' ? 'No pinned chats' : 'No chats yet'}</p>
      )}
      <ul>
        {visibleChats.map(chat => (
          <li key={chat.id}>
            <button className="chat-name" type="button" title={chatTooltip(chat)} disabled={disabled}
              aria-current={selectedId === chat.id ? 'page' : undefined}
              onClick={() => onOpen(chat.id)}>
              {chat.title}
            </button>
            {chatControl(chat)}
          </li>
        ))}
      </ul>
      <div className="compact-history">
        <select aria-label="Recent chats" title={selected && chatTooltip(selected)} value={selected?.id ?? ''} disabled={disabled || !matches.length}
          onChange={event => onOpen(event.target.value)}>
          <option value="" disabled>{query ? (matches.length === 1 ? '1 match' : `${matches.length} matches`) : 'Recents'}</option>
          {matches.map(chat => <option key={chat.id} value={chat.id}>{chat.title}</option>)}
        </select>
        {selected && chatControl(selected)}
      </div>
    </nav>
  )
}
