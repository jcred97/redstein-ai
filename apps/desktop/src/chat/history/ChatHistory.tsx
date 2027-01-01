import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ChatChanges, ChatSummary } from '../../bridge/chat'
import { formatChatTime } from '../transcript/chatTime'
import { ChatActions } from './ChatActions'
import { useHistoryWindow } from './useHistoryWindow'
import './ChatHistory.css'

function updatedTime(chat: ChatSummary) {
  const time = Date.parse(chat.updatedAt ?? '')
  return Number.isFinite(time) ? time : -Infinity
}

function chatTooltip(chat: ChatSummary) {
  const time = formatChatTime(chat.updatedAt)
  return time ? `${chat.title}\nLast updated ${time}` : chat.title
}

export type HistoryLayout = 'sidebar' | 'compact' | 'hidden'

type ChatHistoryProps = {
  layout: HistoryLayout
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
  onExport: (chat: ChatSummary) => void
  disabled: boolean
}

export function ChatHistory({ layout, chats, selectedId, busyIds, protectedIds, onNew, onOpen, onDelete, onUpdate, onRename, onMoveToCoding, onExport, disabled }: ChatHistoryProps) {
  const [filter, setFilter] = useState('recent')
  const [search, setSearch] = useState<string | null>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const searching = search !== null
  useLayoutEffect(() => {
    if (searching) searchInput.current?.focus()
  }, [searching])
  const query = search?.trim().toLocaleLowerCase() ?? ''
  const hidden = layout === 'hidden'
  const visibleChats = useMemo(() => {
    if (hidden) return []
    const words = query ? query.split(/\s+/) : []
    return chats.filter(chat => {
      if (filter === 'recent' && chat.archived) return false
      if (filter === 'archived' && !chat.archived) return false
      if (filter === 'pinned' && (!chat.pinned || chat.archived)) return false
      if (!words.length) return true
      const title = chat.title.toLocaleLowerCase()
      return words.every(word => title.includes(word))
    }).sort((a, b) => {
      const aBusy = busyIds.has(a.id)
      const bBusy = busyIds.has(b.id)
      if (aBusy || bBusy) return Number(bBusy) - Number(aBusy)
      return updatedTime(b) - updatedTime(a)
    })
  }, [chats, busyIds, filter, query, hidden])
  const rows = useHistoryWindow(visibleChats, layout === 'sidebar', filter, query)
  const previousBusy = useRef(busyIds)
  useLayoutEffect(() => {
    if (selectedId && busyIds.has(selectedId) && !previousBusy.current.has(selectedId)
        && visibleChats.some(chat => chat.id === selectedId)) rows.resetScroll()
    previousBusy.current = busyIds
  }, [busyIds, selectedId, visibleChats, rows.resetScroll])
  if (hidden) return null
  const selected = layout === 'compact' ? visibleChats.find(chat => chat.id === selectedId) : undefined

  function chatControl(chat: ChatHistoryProps['chats'][number]) {
    if (busyIds.has(chat.id)) {
      return <span className="chat-spinner" role="status" aria-label={`Reply in progress for ${chat.title}`} />
    }
    if (disabled || protectedIds.has(chat.id)) return null
    return <ChatActions key={chat.id} chat={chat} onDelete={onDelete} onUpdate={onUpdate}
      onRename={onRename} onMoveToCoding={onMoveToCoding} onExport={onExport} />
  }

  return (
    <nav id="chat-history" className="chat-history" aria-label="Chat history">
      <div className="history-header">
        <div className="history-filter">
          <select aria-label="Filter chats" value={filter} onChange={event => setFilter(event.target.value)}>
            <option value="all">All chats</option>
            <option value="recent">Active chats</option>
            <option value="archived">Archived chats</option>
            <option value="pinned">Pinned chats</option>
          </select>
        </div>
        <button type="button" aria-label="New chat" title="New chat" disabled={disabled} onClick={() => {
          setSearch(null)
          setFilter('recent')
          rows.resetScroll()
          onNew()
        }}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none"
            stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 4H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-4M8 12l1-3 7-7 2 2-7 7-3 1Z" />
          </svg>
        </button>
        <button type="button" aria-label="Search chats" title="Search chats" ref={searchButton}
          aria-expanded={searching} onClick={() => setSearch(searching ? null : '')}>
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20" fill="none"
            stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <circle cx="8.5" cy="8.5" r="5.75" />
            <path d="m13 13 4.25 4.25" />
          </svg>
        </button>
      </div>
      {searching && (
        <div className="chat-search" onKeyDown={event => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            setSearch(null)
            searchButton.current?.focus()
          }
        }}>
          <input type="search" aria-label="Search chats" placeholder="Filter by title"
            ref={searchInput} value={search} onChange={event => setSearch(event.target.value)} />
          {search && (
            <button type="button" aria-label="Clear search" onClick={() => {
              setSearch('')
              searchInput.current?.focus()
            }}>×</button>
          )}
        </div>
      )}
      {layout === 'sidebar' ? (
        <>
          {query && !visibleChats.length && <p role="status">No matching chats</p>}
          {!query && !visibleChats.length && filter !== 'recent' && (
            <p role="status">{filter === 'archived' ? 'No archived chats' : filter === 'pinned' ? 'No pinned chats' : 'No chats yet'}</p>
          )}
          <ul ref={rows.list} style={rows.style} onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) rows.setFocusedId(null)
          }}>
            {rows.items.map(({ chat, index, top }) => (
              <li key={chat.id} aria-posinset={index + 1} aria-setsize={visibleChats.length}
                style={{ top }} onFocus={() => rows.setFocusedId(chat.id)}>
                <button className="chat-name" type="button" title={chatTooltip(chat)} disabled={disabled}
                  aria-current={selectedId === chat.id ? 'page' : undefined}
                  onClick={() => onOpen(chat.id)}>
                  {chat.title}
                </button>
                {chatControl(chat)}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <div className="compact-history">
          <select aria-label="Recent chats" title={selected && chatTooltip(selected)} value={selected?.id ?? ''} disabled={disabled || !visibleChats.length}
            onChange={event => onOpen(event.target.value)}>
            <option value="" disabled>{query ? (visibleChats.length === 1 ? '1 match' : `${visibleChats.length} matches`) : 'Select chat'}</option>
            {visibleChats.map(chat => <option key={chat.id} value={chat.id}>{chat.title}</option>)}
          </select>
          {selected && chatControl(selected)}
        </div>
      )}
    </nav>
  )
}
