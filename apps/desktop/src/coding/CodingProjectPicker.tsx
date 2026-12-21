import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import type { Project } from '../bridge/projects'
import { CodingLogo } from './CodingLogo'
import './CodingProjectPicker.css'

type PickerProps = {
  projects: Project[]
  selected?: Project
  disabled: boolean
  loading: boolean
  error: string
  onRetry: () => void
  onSelect: (id: string) => void
  onCreate: () => void
}

export function CodingProjectPicker({ projects, selected, disabled, loading, error, onRetry, onSelect, onCreate }: PickerProps) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const id = useId()
  const search = query.trim().toLowerCase()
  const matches = projects.filter(project => project.name.toLowerCase().includes(search))

  useEffect(() => {
    if (!open) return
    function dismiss(event: PointerEvent) {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    return () => document.removeEventListener('pointerdown', dismiss)
  }, [open])

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  function navigate(event: KeyboardEvent<HTMLDivElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('input, button'))
      const index = controls.findIndex(control => control === event.target)
      const step = event.key === 'ArrowDown' ? 1 : -1
      controls[(index + step + controls.length) % controls.length].focus()
    } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement && matches.length) {
      event.preventDefault()
      onSelect(matches[0].id)
      close()
    }
  }

  return (
    <div className="coding-picker" ref={root} onBlur={event => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false)
    }}>
      <button type="button" ref={trigger} disabled={disabled} className="coding-picker-trigger" aria-label="Choose project"
        title={selected?.name ?? 'Choose project'} aria-haspopup="dialog" aria-expanded={open}
        aria-controls={open ? id : undefined} aria-describedby={selected ? id + '-name' : undefined}
        onClick={() => { setQuery(''); setOpen(!open) }}>
        {selected ? <CodingLogo logo={selected.logo} /> : <span aria-hidden="true">{'\uE8B7'}</span>}
        <span id={id + '-name'}>{selected?.name ?? 'Choose project'}</span>
        <span aria-hidden="true">{open ? '\uE70D' : '\uE70E'}</span>
      </button>
      {open && (
        <div className="coding-picker-panel" role="dialog" id={id} aria-label="Choose project" onKeyDown={navigate}>
          <label>
            <span aria-hidden="true">{'\uE721'}</span>
            <input type="search" aria-label="Search projects" placeholder="Search projects" autoFocus
              value={query} onChange={event => setQuery(event.target.value)} />
          </label>
          <div className="coding-picker-results">
            {error && <button type="button" onClick={onRetry}>Retry loading projects</button>}
            {!matches.length && !error && (
              <p role="status">{loading ? 'Loading projects…' : search ? 'No matching projects' : 'No Coding projects yet.'}</p>
            )}
            {matches.map(project => (
              <button type="button" key={project.id} title={project.name} aria-pressed={project.id === selected?.id}
                onClick={() => { onSelect(project.id); close() }}>
                <CodingLogo logo={project.logo} />
                <span>{project.name}</span>
                {project.id === selected?.id && <span aria-hidden="true">{'\uE73E'}</span>}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => { close(); onCreate() }}>
            <span aria-hidden="true">{'\uE710'}</span>
            New project
          </button>
        </div>
      )}
    </div>
  )
}
