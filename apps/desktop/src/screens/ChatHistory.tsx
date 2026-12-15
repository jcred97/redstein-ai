import { useId, useRef, useState } from 'react'
import { formatChatTime } from '../components/chat/chatTime'
import './ChatHistory.css'

export type ChatSummary = { id: string; title: string; updatedAt?: string }

function chatTooltip(chat: ChatSummary) {
  const time = formatChatTime(chat.updatedAt)
  return time ? `${chat.title}\nLast updated ${time}` : chat.title
}

type ChatHistoryProps = {
  chats: ChatSummary[]
  selectedId: string | null
  busyIds: ReadonlySet<string>
  protectedIds: ReadonlySet<string>
  onNew: () => void
  onOpen: (id: string) => void
  onDelete: (id: string) => void
  disabled: boolean
}

export function ChatActions({ chat, onDelete }: {
  chat: ChatHistoryProps['chats'][number]
  onDelete: ChatHistoryProps['onDelete']
}) {
  const menuId = useId()
  return (
    <>
      <button className="chat-more" type="button" title="More" aria-label={`More options for ${chat.title}`}
        popoverTarget={menuId}>…</button>
      <div id={menuId} className="chat-menu" popover="auto">
        <button type="button" onClick={event => {
          event.currentTarget.parentElement?.hidePopover()
          onDelete(chat.id)
        }}>
          <span aria-hidden="true">{'\uE74D'}</span>
          Delete chat
        </button>
      </div>
    </>
  )
}

export function ChatHistory({ chats, selectedId, busyIds, protectedIds, onNew, onOpen, onDelete, disabled }: ChatHistoryProps) {
  const selected = chats.find(chat => chat.id === selectedId)
  const [search, setSearch] = useState<string | null>(null)
  const searchButton = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const query = search?.trim().toLowerCase()
  const matches = query ? chats.filter(chat => chat.title.toLowerCase().includes(query)) : chats

  function chatControl(chat: ChatHistoryProps['chats'][number]) {
    if (busyIds.has(chat.id)) {
      return <span className="chat-spinner" role="status" aria-label={`Reply in progress for ${chat.title}`} />
    }
    if (disabled || protectedIds.has(chat.id)) return null
    return <ChatActions chat={chat} onDelete={onDelete} />
  }

  return (
    <nav className="chat-history" aria-label="Chat history">
      <button className="new-chat" type="button" onClick={() => {
        setSearch(null)
        onNew()
      }} disabled={disabled}>
        <span aria-hidden="true">{'\uE70F'}</span>
        New chat
      </button>
      <button className="search-chats" type="button" ref={searchButton} aria-expanded={search !== null}
        onClick={() => setSearch(search === null ? '' : null)}>
        <span aria-hidden="true">{'\uE721'}</span>
        Search chats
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
      <h2>Recents</h2>
      {query && !matches.length && <p role="status">No matching chats</p>}
      <ul>
        {matches.map(chat => (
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
        <select aria-label="Recent chats" title={selected && chatTooltip(selected)} value={selectedId ?? ''} disabled={disabled || !chats.length}
          onChange={event => onOpen(event.target.value)}>
          <option value="" disabled>Recents</option>
          {chats.map(chat => <option key={chat.id} value={chat.id}>{chat.title}</option>)}
        </select>
        {selected && chatControl(selected)}
      </div>
    </nav>
  )
}
