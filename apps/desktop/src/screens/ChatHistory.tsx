import { useId } from 'react'
import './ChatHistory.css'

type ChatHistoryProps = {
  chats: { id: string; title: string }[]
  selectedId: string | null
  busyIds: ReadonlySet<string>
  protectedIds: ReadonlySet<string>
  onNew: () => void
  onOpen: (id: string) => void
  onDelete: (id: string) => void
  disabled: boolean
}

function ChatActions({ chat, onDelete }: {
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

  function chatControl(chat: ChatHistoryProps['chats'][number]) {
    if (busyIds.has(chat.id)) {
      return <span className="chat-spinner" role="status" aria-label={`Reply in progress for ${chat.title}`} />
    }
    if (disabled || protectedIds.has(chat.id)) return null
    return <ChatActions chat={chat} onDelete={onDelete} />
  }

  return (
    <nav className="chat-history" aria-label="Chat history">
      <button className="new-chat" type="button" onClick={onNew} disabled={disabled}>
        <span aria-hidden="true">{'\uE70F'}</span>
        New chat
      </button>
      <h2>Recents</h2>
      <ul>
        {chats.map(chat => (
          <li key={chat.id}>
            <button className="chat-name" type="button" title={chat.title} disabled={disabled}
              aria-current={selectedId === chat.id ? 'page' : undefined}
              onClick={() => onOpen(chat.id)}>
              {chat.title}
            </button>
            {chatControl(chat)}
          </li>
        ))}
      </ul>
      <div className="compact-history">
        <select aria-label="Recent chats" value={selectedId ?? ''} disabled={disabled || !chats.length}
          onChange={event => onOpen(event.target.value)}>
          <option value="" disabled>Recents</option>
          {chats.map(chat => <option key={chat.id} value={chat.id}>{chat.title}</option>)}
        </select>
        {selected && chatControl(selected)}
      </div>
    </nav>
  )
}
