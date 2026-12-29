import { useEffect, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { ChatChanges, ChatSummary } from '../../bridge/chat'
import '../../shared/ui/ActionMenu.css'
import './ChatActions.css'

type ChatActionsProps = {
  chat: ChatSummary
  onRename: (chat: ChatSummary) => void
  onMoveToCoding: (chat: ChatSummary) => void
  onExport: (chat: ChatSummary) => void
  onUpdate: (id: string, changes: ChatChanges) => Promise<boolean>
  onDelete: (id: string) => void
}

export function ChatActions({ chat, onRename, onMoveToCoding, onExport, onUpdate, onDelete }: ChatActionsProps) {
  const menuId = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    if (!mounted || !trigger.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) menu.current?.hidePopover()
    })
    observer.observe(trigger.current)
    return () => observer.disconnect()
  }, [mounted])

  function mountMenu() {
    // The browser looks up the popover target as soon as the click handler returns.
    if (!mounted) flushSync(() => setMounted(true))
  }

  function action(label: string, path: string, run: () => void) {
    return (
      <button type="button" onClick={() => {
        menu.current?.hidePopover()
        run()
      }}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none"
          stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
          <path d={path} />
        </svg>
        {label}
      </button>
    )
  }

  return (
    <>
      <button ref={trigger} className="chat-more" type="button" title="More" aria-label={`More options for ${chat.title}`}
        popoverTarget={menuId} aria-expanded={mounted} onClick={mountMenu}>&hellip;</button>
      {mounted && (
        <div ref={menu} id={menuId} className="chat-menu chat-actions" popover="auto" role="group" aria-label="Chat actions"
          onToggle={event => { if (event.newState === 'closed') setMounted(false) }}>
          {action('Rename', 'M3 13 13 3a2.83 2.83 0 0 1 4 4L7 17l-5 1 1-5Zm9-9 4 4', () => onRename(chat))}
          {chat.mode === 'codex' && chat.connection === 'chatgpt' &&
            action('Move to Coding', 'M3 10h14m-6-6 6 6-6 6', () => onMoveToCoding(chat))}
          {action(chat.pinned ? 'Unpin chat' : 'Pin chat',
            chat.pinned ? 'M2 2l16 16M10 5l2-3 6 6-3 2M6 9l-4 2 7 7 2-4M5.5 14.5 2 18'
              : 'M12 2l6 6M13 3 7 9l-5 2 7 7 2-5 6-6M5.5 14.5 2 18',
            () => onUpdate(chat.id, { pinned: !chat.pinned }))}
          {action(chat.archived ? 'Restore chat' : 'Archive chat',
            chat.archived ? 'M3 5v6h6M3 11a7 7 0 1 1 2 4' : 'M2 3h16v4H2zM4 7v10h12V7M8 10h4',
            () => onUpdate(chat.id, { archived: !chat.archived }))}
          {action('Export chat', 'M10 2v10m-4-4 4 4 4-4M3 12v5h14v-5', () => onExport(chat))}
          <hr />
          {action('Delete chat', 'M2 5h16M7 5V2h6v3M4 5l1 13h10l1-13M8 9v5m4-5v5', () => onDelete(chat.id))}
        </div>
      )}
    </>
  )
}
