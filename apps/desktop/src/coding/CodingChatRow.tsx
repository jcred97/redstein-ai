import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { ChatSummary } from '../bridge/chat'
import type { Project } from '../bridge/projects'
import './CodingProjectMenu.css'
import './CodingChatRow.css'

type Props = {
  chat: ChatSummary
  projects: Project[]
  current: boolean
  busy: boolean
  disabled: boolean
  onOpen: () => void
  onPin: () => void
  onRename: () => void
  onCopy: () => void
  onMove: (project: Project) => void
  onArchive: () => void
  onDelete: () => void
}

const icons = {
  pin: 'M12 2l6 6M13 3 7 9l-5 2 7 7 2-5 6-6M5.5 14.5 2 18',
  archive: 'M2 3h16v4H2zM4 7v9q0 1 1 1h10q1 0 1-1V7M8 10h4',
  rename: 'm3 13 10-10a2.8 2.8 0 0 1 4 4L7 17l-5 1zM11 5l4 4',
  copy: 'M7 7h10v10H7zM4 13H3V3h10v1',
  move: 'M8 16H3V4h5l2 2h7v3M10 13h8m-3-3 3 3-3 3',
  arrow: 'm7 4 6 6-6 6',
  delete: 'M2 5h16M7 5V2h6v3M4 5l1 13h10l1-13M8 9v5m4-5v5',
}

function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor"
      strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={icons[name]} />
    </svg>
  )
}

export function CodingChatRow({ chat, projects, current, busy, disabled, onOpen, onPin, onRename,
  onCopy, onMove, onArchive, onDelete }: Props) {
  const title = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const move = useRef<HTMLButtonElement>(null)
  const destinations = useRef<HTMLDivElement>(null)
  const [point, setPoint] = useState<{ x: number; y: number }>()
  const [expanded, setExpanded] = useState(false)
  const pin = chat.pinned ? 'Unpin' : 'Pin'
  const locked = disabled || busy
  const choices = point ? projects.filter(project => project.id !== chat.projectId) : []

  useLayoutEffect(() => {
    const panel = menu.current
    if (!point || !panel) return
    panel.showPopover()
    panel.style.left = Math.max(8, Math.min(point.x, innerWidth - panel.offsetWidth - 8)) + 'px'
    panel.style.top = Math.max(8, Math.min(point.y, innerHeight - panel.offsetHeight - 8)) + 'px'
    panel.querySelector<HTMLButtonElement>('button:enabled')?.focus()
  }, [point])

  useLayoutEffect(() => {
    if (expanded) destinations.current?.querySelector('button')?.focus()
  }, [expanded])

  function close() {
    setPoint(undefined)
    setExpanded(false)
  }

  function choose(action?: () => void) {
    menu.current?.hidePopover()
    close()
    title.current?.focus({ preventScroll: true })
    action?.()
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return
    const key = event.key.toLowerCase()
    const panel = expanded ? destinations.current : menu.current
    if (!panel) return
    if (key === 'arrowdown' || key === 'arrowup') {
      const options = Array.from(panel.querySelectorAll<HTMLButtonElement>('button:enabled'))
      const index = options.indexOf(document.activeElement as HTMLButtonElement)
      const next = key === 'arrowdown' ? index + 1 : Math.max(index, 0) - 1
      options[(next + options.length) % options.length]?.focus()
    } else if (key === 'arrowright' && event.target === move.current && !move.current?.disabled) {
      setExpanded(true)
    } else if (expanded && (key === 'escape' || key === 'arrowleft')) {
      setExpanded(false)
      move.current?.focus()
    } else if (key === 'escape') {
      choose()
    } else if (!locked && !expanded && ['p', 'r', 'a'].includes(key)) {
      if (!event.repeat) choose(key === 'p' ? onPin : key === 'r' ? onRename : onArchive)
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <li className="coding-chat-row" onContextMenu={event => {
      event.preventDefault()
      if (!menu.current?.contains(event.target as Node)) {
        setExpanded(false)
        setPoint({ x: event.clientX, y: event.clientY })
      }
    }}>
      <button type="button" ref={title} className="coding-chat-name" aria-current={current ? 'page' : undefined}
        aria-label={chat.title} title={chat.title} onClick={onOpen} aria-keyshortcuts="Shift+F10"
        onKeyDown={event => {
          if (event.key !== 'ContextMenu' && !(event.shiftKey && event.key === 'F10')) return
          event.preventDefault()
          const rect = event.currentTarget.getBoundingClientRect()
          setPoint({ x: rect.left + 12, y: rect.bottom })
        }}>
        <span>{chat.title}</span>
        {busy && <span className="chat-spinner" role="status" aria-label="Reply in progress" />}
        {chat.pinned && !point && <Icon name="pin" />}
      </button>
      <div className="coding-chat-quick" hidden={!!point}>
        <button type="button" title={pin} aria-label={pin + ' chat ' + chat.title} aria-pressed={!!chat.pinned}
          disabled={locked} onClick={onPin}><Icon name="pin" /></button>
        <button type="button" title="Archive" aria-label={'Archive chat ' + chat.title}
          disabled={locked} onClick={onArchive}><Icon name="archive" /></button>
      </div>
      {point && (
        <div ref={menu} popover="auto" role="group" aria-label="Chat actions" className="coding-project-menu coding-chat-menu"
          onKeyDown={navigate} onBeforeToggle={event => { if (event.newState === 'closed') close() }}>
          <button type="button" disabled={locked} aria-keyshortcuts="P" onClick={() => choose(onPin)}>
            <Icon name="pin" />{pin}<kbd aria-hidden="true">P</kbd>
          </button>
          <button type="button" disabled={locked} aria-keyshortcuts="R" aria-haspopup="dialog" onClick={() => choose(onRename)}>
            <Icon name="rename" />Rename<kbd aria-hidden="true">R</kbd>
          </button>
          <button type="button" onClick={() => choose(onCopy)}><Icon name="copy" />Copy title</button>
          <hr />
          <div onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false) }}>
            <button type="button" ref={move} disabled={locked || !choices.length} aria-expanded={expanded}
              onClick={() => setExpanded(!expanded)}>
              <Icon name="move" />Move to project<Icon name="arrow" />
            </button>
            {expanded && (
              <div ref={destinations} role="group" aria-label="Move to project" className="coding-section-menu">
                {choices.map(project => (
                  <button type="button" key={project.id} disabled={locked} onClick={() => choose(() => onMove(project))}>
                    <span title={project.name}>{project.name}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
          <hr />
          <button type="button" disabled={locked} aria-keyshortcuts="A" onClick={() => choose(onArchive)}>
            <Icon name="archive" />Archive<kbd aria-hidden="true">A</kbd>
          </button>
          <button type="button" disabled={locked} aria-haspopup="dialog" onClick={() => choose(onDelete)}>
            <Icon name="delete" />Delete
          </button>
        </div>
      )}
    </li>
  )
}
