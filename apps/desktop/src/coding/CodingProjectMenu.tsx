import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import type { Project } from '../bridge/projects'
import './CodingProjectMenu.css'

type Props = {
  project: Project
  sections: string[]
  onPin: () => void
  onSettings: () => void
  onSection: (section: string | null) => void
  onNewSection: () => void
  onArchive: () => void
  onRemove: () => void
}

function Icon({ path }: { path: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 20 20" fill="none" stroke="currentColor"
      strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={path} />
    </svg>
  )
}

export function CodingProjectMenu({ project, sections, onPin, onSettings, onSection, onNewSection, onArchive, onRemove }: Props) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const move = useRef<HTMLButtonElement>(null)
  const destinations = useRef<HTMLDivElement>(null)
  const [expanded, setExpanded] = useState(false)

  useLayoutEffect(() => {
    if (expanded) destinations.current?.querySelector('button')?.focus()
  }, [expanded])

  function choose(action: () => void) {
    menu.current?.hidePopover()
    setExpanded(false)
    action()
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return
    const key = event.key.toLowerCase()
    const panel = expanded ? destinations.current : menu.current
    if (!panel) return
    if (key === 'arrowdown' || key === 'arrowup') {
      const options = Array.from(panel.querySelectorAll('button'))
      const index = options.indexOf(document.activeElement as HTMLButtonElement)
      const next = key === 'arrowdown' ? index + 1 : Math.max(index, 0) - 1
      options[(next + options.length) % options.length].focus()
    } else if (key === 'arrowright' && event.target === move.current) {
      setExpanded(true)
    } else if (expanded && (key === 'escape' || key === 'arrowleft')) {
      setExpanded(false)
      move.current?.focus()
    } else if (key === 'escape') {
      menu.current?.hidePopover()
      trigger.current?.focus()
    } else if (!expanded && ['p', 'e', 'a'].includes(key)) {
      if (!event.repeat) choose(key === 'p' ? onPin : key === 'e' ? onSettings : onArchive)
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <>
      <button ref={trigger} type="button" className="coding-menu-trigger" title="Project options"
        aria-label={`Project options for ${project.name}`} popoverTarget={id}
        onClick={() => {
          setExpanded(false)
          requestAnimationFrame(() => menu.current?.querySelector('button')?.focus())
        }}>…</button>
      <div id={id} ref={menu} popover="auto" role="group" aria-label="Project actions" className="coding-project-menu"
        onKeyDown={navigate} onBeforeToggle={event => { if (event.newState === 'closed') setExpanded(false) }}>
        <button type="button" aria-keyshortcuts="P" onClick={() => choose(onPin)}>
          <Icon path="M12 2l6 6M13 3 7 9l-5 2 7 7 2-5 6-6M5.5 14.5 2 18" />
          {project.pinned ? 'Unpin project' : 'Pin project'}<kbd aria-hidden="true">P</kbd>
        </button>
        <button type="button" aria-keyshortcuts="E" aria-haspopup="dialog" onClick={() => choose(onSettings)}>
          <Icon path="M8 2h4l.6 2.2 1.8 1 2.1-.5 2 3.5-1.6 1.5v1l1.6 1.5-2 3.5-2.1-.5-1.8 1L12 18H8l-.6-1.8-1.8-1-2.1.5-2-3.5 1.6-1.5v-1L1.5 8.2l2-3.5 2.1.5 1.8-1ZM13 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0" />
          Local project settings<kbd aria-hidden="true">E</kbd>
        </button>
        <hr />
        <div onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setExpanded(false) }}>
          <button type="button" ref={move} aria-expanded={expanded} aria-controls={expanded ? id + '-sections' : undefined}
            onClick={() => setExpanded(!expanded)}>
            <Icon path="M2 5h1m4 0h11M2 10h1m4 0h11M2 15h1m4 0h11" />
            Move to section<Icon path="m7 4 6 6-6 6" />
          </button>
          {expanded && (
            <div id={id + '-sections'} ref={destinations} role="group" aria-label="Sections" className="coding-section-menu">
              {sections.map(section => (
                <button key={section} type="button" aria-pressed={project.section === section}
                  onClick={() => choose(() => onSection(section))}>
                  <span title={section}>{section}</span>
                  {project.section === section && <Icon path="m3 10 5 5 9-10" />}
                </button>
              ))}
              <button type="button" aria-pressed={!project.section} onClick={() => choose(() => onSection(null))}>
                No section{!project.section && <Icon path="m3 10 5 5 9-10" />}
              </button>
              <hr />
              <button type="button" aria-haspopup="dialog" onClick={() => choose(onNewSection)}>
                <Icon path="M3 10h14M10 3v14" />New section
              </button>
            </div>
          )}
        </div>
        <hr />
        <button type="button" aria-keyshortcuts="A" aria-haspopup="dialog" onClick={() => choose(onArchive)}>
          <Icon path="M2 3h16v4H2zM4 7v9q0 1 1 1h10q1 0 1-1V7M8 10h4" />
          Archive chats<kbd aria-hidden="true">A</kbd>
        </button>
        <hr />
        <button type="button" aria-haspopup="dialog" onClick={() => choose(onRemove)}>
          <Icon path="M4 4l12 12M4 16 16 4" />Remove project
        </button>
      </div>
    </>
  )
}
