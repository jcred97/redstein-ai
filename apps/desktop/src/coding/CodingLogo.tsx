import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import './CodingLogo.css'

const colors: Record<string, string> = {
  gray: '#d6dae4', red: '#ff686e', orange: '#ff8849', yellow: '#ffd447',
  green: '#42ca82', blue: '#419eff', purple: '#b181fc', pink: '#ff8cc4',
}

const icons: Record<string, string> = {
  folder: 'M2 7V5a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7h16',
  money: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M10 4v2m0 8v2M13 7c-1-2-6-2-6 1 0 2 6 2 6 4 0 3-5 3-6 1',
  book: 'M16 2H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h10V2M4 16q0-2 2-2h10',
  graduation: 'M1 7l9-4 9 4-9 4zM5 9v5q5 5 10 0V9m3-1v6',
  pencil: 'M2 18l1-5L14 2q4 0 4 4L7 17zM11 5l4 4',
  pen: 'M2 18l3-11 9-3 2 2-3 9zM2 18l7-7M9 10a1 1 0 1 0 2 0 1 1 0 1 0-2 0M13 3l1-1 4 4-1 1',
  code: 'M7 3C2 3 8 10 2 10c6 0 0 7 5 7M13 3c5 0-1 7 5 7-6 0 0 7-5 7',
  terminal: 'M4 3h12q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V5q0-2 2-2M6 7l3 3-3 3m5 0h3',
  music: 'M7 15V5l10-3v10M7 15a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0M17 12a3 2.5 0 1 1-6 0 3 2.5 0 1 1 6 0',
  popcorn: 'M3 8h14l-2 10H5zM8 8l1 10m3-10-1 10M4 8Q0 4 6 4q4-5 8 0 6 0 2 4',
  tools: 'M3 2l3 1 11 11-3 3L3 6zM11 6l4-4 3 3-4 4M9 14l-4 4-3-3 4-4',
  palette: 'M10 2a8 8 0 0 0 0 16q3 0 2-3t3-3c5 0 3-10-5-10M6 8h.5M10 6h.5M14 8h.5M6 12h.5',
  stethoscope: 'M5 3H3v5a4 4 0 0 0 8 0V3H9M7 12v2a4 4 0 0 0 8 0v-3M17 9a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  medical: 'M8 2h4v6h6v4h-6v6H8v-6H2V8h6z',
  flower: 'M10 17Q2 9 10 2q8 7 0 15M6 8 2 6q-1 11 8 11 9 0 8-11l-4 2',
  briefcase: 'M4 6h12q2 0 2 2v7q0 2-2 2H4q-2 0-2-2V8q0-2 2-2M7 6V3h6v3M2 10q8 3 16 0M10 11v2',
  chart: 'M2 17V9h5v8zm5 0V2h5v15zm5 0V6h5v11z',
  medal: 'M7 8 3 2h5l3 5m0-3 1-2h5l-4 6M15 13a5 5 0 1 1-10 0 5 5 0 1 1 10 0',
  dumbbell: 'M2 7v6m16-6v6M4 5h3v10H4zM13 5h3v10h-3zM7 10h6',
  notebook: 'M4 3h12v14H4zM2 6h4m-4 4h4m-4 4h4M9 7h4m-4 3h2',
  scales: 'M10 2v15m-5 0h10M2 5l8-1 8 1M4 5l-3 7a3 3 0 0 0 6 0zM16 5l-3 7a3 3 0 0 0 6 0z',
  microphone: 'M7 5a3 3 0 1 1 6 0v4a3 3 0 1 1-6 0zM4 9a6 6 0 0 0 12 0m-6 0v3m-3 0h6',
  plane: 'M2 8l7 1 6-6q4-2 2 2l-6 6 1 7-2-1-3-5-4 2 2-4z',
  globe: 'M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0M13.5 10a3.5 8 0 1 1-7 0 3.5 8 0 1 1 7 0M2 10h16',
  wrench: 'M11 11a5 5 0 0 0 7-6l-4 3-2-2 3-4a5 5 0 0 0-6 7l-7 6 3 3z',
  paw: 'M10 9c-3 0-8 9-3 8q3-1 6 0c5 1 0-8-3-8M3 7v2M7 3v2m6-2v2m4 2v2',
  flask: 'M7 2h6M8 2v6l-6 9h16l-6-9V2M6 12h8',
  brain: 'M10 5Q6 0 5 5q-4 1-2 5-2 4 2 5 1 5 5 0zM10 5q4-5 5 0 4 1 2 5 2 4-2 5-1 5-5 0M3 10h2m10 0h2',
  heart: 'M10 17C-6 7 6-2 10 6c4-8 16 1 0 11z',
  gift: 'M2 7h16v4H2zM4 11v7h12v-7M10 18V7C-1 7 6-4 10 7c4-11 11 0 0 0',
  star: 'M10 2l2.5 5 5.5 1-4 4 1 6-5-3-5 3 1-6-4-4 5.5-1z',
  rocket: 'M5 11Q9 2 18 2q0 9-9 13zM7 7H5l-3 4h3m8 2v2l-4 3v-3m-4-1-3 4 4-3M13 7h.5',
}

const emoji: Record<string, string> = {
  rocket: '🚀', globe: '🌎', heart: '❤️', star: '⭐', fire: '🔥', lightning: '⚡', rainbow: '🌈', moon: '🌙',
  folder: '📁', computer: '💻', robot: '🤖', game: '🎮', tools: '🛠️', bulb: '💡', target: '🎯', chart: '📈',
  books: '📚', pencil: '✏️', palette: '🎨', music: '🎵', camera: '📸', plane: '✈️', home: '🏠', coffee: '☕',
  smile: '😊', sunglasses: '😎', brain: '🧠', cat: '🐱', dog: '🐶', fox: '🦊', flower: '🌸', plant: '🌱',
}

export function CodingLogo({ logo }: { logo?: string | null }) {
  const [kind, name, color] = logo?.split(':') ?? []
  if (kind === 'emoji' && Object.hasOwn(emoji, name)) {
    return <span className="coding-logo" aria-hidden="true">{emoji[name]}</span>
  }
  const custom = kind === 'icon' && Object.hasOwn(icons, name) && Object.hasOwn(colors, color)
  return (
    <svg className="coding-logo" width="16" height="16" viewBox="0 0 20 20" fill="none" aria-hidden="true"
      style={custom ? { color: colors[color] } : undefined}
      stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      <path d={custom ? icons[name] : icons.globe} />
    </svg>
  )
}

type Props = {
  logo: string | null
  onChange: (logo: string | null) => void
  disabled: boolean
}

function label(name: string) {
  return name[0].toUpperCase() + name.slice(1)
}

export function CodingLogoPicker({ logo, onChange, disabled }: Props) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [showEmoji, setShowEmoji] = useState(false)
  const [query, setQuery] = useState('')
  const [kind, name, color = 'red'] = logo?.split(':') ?? []
  const search = showEmoji ? 'Search emoji' : 'Search icons'
  const matches = Object.keys(showEmoji ? emoji : icons).filter(key => key.includes(query.trim().toLowerCase()))

  useEffect(() => {
    if (!open) return
    function dismiss(event: Event) {
      const target = event.target as Node
      if (!panel.current?.contains(target) && !trigger.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('pointerdown', dismiss)
    document.addEventListener('focusin', dismiss)
    return () => {
      document.removeEventListener('pointerdown', dismiss)
      document.removeEventListener('focusin', dismiss)
    }
  }, [open])

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  function handleEscape(event: KeyboardEvent) {
    if (open && event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
    }
  }

  function choose(value: string | null) {
    onChange(value)
    close()
  }

  return (
    <>
      <button ref={trigger} className="coding-logo-trigger" type="button" disabled={disabled} onKeyDown={handleEscape}
        aria-label="Change project logo" title="Change project logo" aria-haspopup="dialog"
        aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => {
          setQuery('')
          setShowEmoji(kind === 'emoji')
          setOpen(!open)
        }}>
        <CodingLogo logo={logo} />
      </button>
      {open && <div ref={panel} id={id} className="coding-logo-picker" role="dialog" aria-label="Project logo"
        onKeyDown={handleEscape}>
        <div className="coding-logo-tabs">
          {['Emoji', 'Icons'].map(tab => (
            <button type="button" key={tab} aria-pressed={showEmoji === (tab === 'Emoji')}
              onClick={() => { setShowEmoji(tab === 'Emoji'); setQuery('') }}>{tab}</button>
          ))}
          <button type="button" onClick={() => choose(null)}>Clear</button>
        </div>
        <input autoFocus type="search" placeholder={search} aria-label={search} value={query}
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === 'Enter') event.preventDefault() }} />
        {!showEmoji && <div className="coding-logo-grid coding-logo-colors" role="group" aria-label="Icon color">
          {Object.entries(colors).map(([key, hex]) => (
            <button type="button" key={key} aria-label={label(key)} title={label(key)} aria-pressed={key === color}
              onClick={() => onChange('icon:' + (kind === 'icon' ? name : 'globe') + ':' + key)}>
              <span style={{ background: hex }} />
            </button>
          ))}
        </div>}
        <div className="coding-logo-grid">
          {matches.map(key => {
            const value = showEmoji ? 'emoji:' + key : 'icon:' + key + ':' + color
            return (
              <button type="button" key={key} aria-label={label(key)} title={label(key)}
                aria-pressed={value === logo} onClick={() => choose(value)}>
                <CodingLogo logo={value} />
              </button>
            )
          })}
        </div>
        {!matches.length && <p role="status">No matches</p>}
      </div>}
    </>
  )
}
