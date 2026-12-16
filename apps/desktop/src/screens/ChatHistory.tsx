import { Fragment, useEffect, useRef, useState } from 'react'
import { formatChatTime } from '../components/chat/chatTime'
import { ChatActions } from './ChatActions'
import { ProjectList, type ProjectListProps } from './ProjectList'
import './ChatHistory.css'

export type ChatSummary = { id: string; title: string; updatedAt?: string; pinned?: boolean; archived?: boolean; projectId?: string | null }
export type ChatChanges = Partial<Pick<ChatSummary, 'title' | 'pinned' | 'archived' | 'projectId'>>

function calendarDay(date: Date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
}

function chatGroup(chat: ChatSummary, today: number) {
  if (chat.archived) return 'Archived'
  if (chat.pinned) return 'Pinned'
  if (!chat.updatedAt) return 'Recent'
  const age = today - calendarDay(new Date(chat.updatedAt))
  if (age <= 0) return 'Today'
  if (age === 1) return 'Yesterday'
  if (age <= 7) return 'Previous 7 days'
  if (age <= 30) return 'Previous 30 days'
  return 'Older'
}

const groupOrder = ['Pinned', 'Recent', 'Today', 'Yesterday', 'Previous 7 days', 'Previous 30 days', 'Older', 'Archived']

function groupChats(chats: ChatSummary[], today: number) {
  const groups = new Map<string, ChatSummary[]>()
  for (const chat of chats) {
    const label = chatGroup(chat, today)
    const items = groups.get(label)
    if (items) items.push(chat)
    else groups.set(label, [chat])
  }
  return groupOrder.flatMap(label => {
    const items = groups.get(label)
    return items ? [{ label, items }] : []
  })
}

function chatTooltip(chat: ChatSummary) {
  const time = formatChatTime(chat.updatedAt)
  return time ? `${chat.title}\nLast updated ${time}` : chat.title
}

type ChatHistoryProps = {
  projectList: Omit<ProjectListProps, 'disabled'>
  chats: ChatSummary[]
  selectedId: string | null
  busyIds: ReadonlySet<string>
  protectedIds: ReadonlySet<string>
  onNew: () => void
  onOpen: (id: string) => void
  onDelete: (id: string) => void
  onUpdate: (id: string, changes: ChatChanges) => Promise<boolean>
  onRename: (chat: ChatSummary) => void
  onExport: (chat: ChatSummary) => void
  disabled: boolean
}

export function ChatHistory({ projectList, chats, selectedId, busyIds, protectedIds, onNew, onOpen, onDelete, onUpdate, onRename, onExport, disabled }: ChatHistoryProps) {
  const [filter, setFilter] = useState('recent')
  const [today, setToday] = useState(() => calendarDay(new Date()))
  useEffect(() => {
    const now = new Date()
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const timer = window.setTimeout(() => setToday(calendarDay(new Date())), midnight.getTime() - now.getTime())
    return () => window.clearTimeout(timer)
  }, [today])
  const [search, setSearch] = useState<string | null>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const query = search?.trim().toLocaleLowerCase()
  const words = query ? query.split(/\s+/) : []
  const matches = chats.filter(chat => {
    if (projectList.projectId && chat.projectId !== projectList.projectId) return false
    const title = chat.title.toLocaleLowerCase()
    return words.every(word => title.includes(word))
  })
  const selected = matches.find(chat => chat.id === selectedId)
  const compactGroups = groupChats(matches, today)
  const groups = compactGroups.filter(({ label }) => {
    if (filter === 'recent') return label !== 'Archived'
    return filter === 'all' || label.toLowerCase() === filter
  })

  function chatControl(chat: ChatHistoryProps['chats'][number]) {
    if (busyIds.has(chat.id)) {
      return <span className="chat-spinner" role="status" aria-label={`Reply in progress for ${chat.title}`} />
    }
    if (disabled || protectedIds.has(chat.id)) return null
    return <ChatActions chat={chat} projects={projectList.projects} onDelete={onDelete} onUpdate={onUpdate} onRename={onRename} onExport={onExport} />
  }

  return (
    <nav className="chat-history" aria-label="Chat history">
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
            }}>×</button>
          )}
        </div>
      )}
      <ProjectList {...projectList} disabled={disabled} />
      <div className="history-filter">
        <select aria-label="Filter chats" value={filter} onChange={event => setFilter(event.target.value)}>
          <option value="recent">Recents</option>
          <option value="pinned">Pinned</option>
          <option value="archived">Archived</option>
          <option value="all">All chats</option>
        </select>
      </div>
      {query && !groups.length && <p role="status">No matching chats</p>}
      {!query && !groups.length && filter === 'recent' && projectList.projectId &&
        <p role="status">No recent chats in this project</p>}
      {!query && !groups.length && filter !== 'recent' && (
        <p role="status">{filter === 'archived' ? 'No archived chats' : filter === 'pinned' ? 'No pinned chats' : 'No chats yet'}</p>
      )}
      <ul>
        {groups.map(({ label, items }) => (
          <Fragment key={label}>
            {label !== 'Recent' && label.toLowerCase() !== filter &&
              <li role="presentation"><h2>{label}</h2></li>}
            {items.map(chat => (
              <li key={chat.id}>
                <button className="chat-name" type="button" title={chatTooltip(chat)} disabled={disabled}
                  aria-current={selectedId === chat.id ? 'page' : undefined}
                  onClick={() => onOpen(chat.id)}>
                  {chat.title}
                </button>
                {chatControl(chat)}
              </li>
            ))}
          </Fragment>
        ))}
      </ul>
      <div className="compact-history">
        <select aria-label="Recent chats" title={selected && chatTooltip(selected)} value={selected?.id ?? ''} disabled={disabled || !matches.length}
          onChange={event => onOpen(event.target.value)}>
          <option value="" disabled>{query ? (matches.length === 1 ? '1 match' : `${matches.length} matches`) : 'Recents'}</option>
          {compactGroups.map(({ label, items }) => (
            <optgroup key={label} label={label}>
              {items.map(chat => <option key={chat.id} value={chat.id}>{chat.title}</option>)}
            </optgroup>
          ))}
        </select>
        {selected && chatControl(selected)}
      </div>
    </nav>
  )
}
