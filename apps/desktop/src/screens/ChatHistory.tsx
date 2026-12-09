import './ChatHistory.css'

type ChatHistoryProps = {
  chats: { id: string; title: string }[]
  selectedId: string | null
  onNew: () => void
  onOpen: (id: string) => void
  disabled: boolean
}

export function ChatHistory({ chats, selectedId, onNew, onOpen, disabled }: ChatHistoryProps) {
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
            <button type="button" title={chat.title} disabled={disabled}
              aria-current={selectedId === chat.id ? 'page' : undefined}
              onClick={() => onOpen(chat.id)}>
              {chat.title}
            </button>
          </li>
        ))}
      </ul>
      <select aria-label="Recent chats" value={selectedId ?? ''} disabled={disabled || !chats.length}
        onChange={event => onOpen(event.target.value)}>
        <option value="" disabled>Recents</option>
        {chats.map(chat => <option key={chat.id} value={chat.id}>{chat.title}</option>)}
      </select>
    </nav>
  )
}
