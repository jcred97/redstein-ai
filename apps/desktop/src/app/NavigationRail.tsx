import React from 'react'
import { CodeIcon } from './CodeIcon'
import './NavigationRail.css'

const destinations = [
  { screen: 'desk', label: 'My desk', icon: '\uE80F' },
  { screen: 'chat', label: 'Ask Redstein', icon: '\uE8BD' },
  { screen: 'coding', label: 'Coding', icon: <CodeIcon size={20} /> },
  { screen: 'finance', label: 'Finance', icon: '\uE825' },
] as const

export type Screen = typeof destinations[number]['screen'] | 'settings'

const graphemes = new Intl.Segmenter()

function initials(name: string) {
  const words = name.split(' ')
  const parts = words.length > 1 ? [words[0], words[words.length - 1]] : words
  return parts.map(word => graphemes.segment(word.toUpperCase()).containing(0)?.segment).join('')
}

function ProfileMenu({ name, onSettings }: { name: string; onSettings: () => void }) {
  const dropdown = React.useRef<HTMLDivElement>(null)

  function openSettings() {
    dropdown.current?.hidePopover()
    onSettings()
  }

  return (
    <>
      <button className="profile-button" type="button" popoverTarget="profile-menu" aria-label="Profile and settings">
        {name ? initials(name) : (
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
            <circle cx="10" cy="6" r="3.5" />
            <path d="M3 18a7 6 0 0 1 14 0" />
          </svg>
        )}
      </button>
      <div className="profile-menu" id="profile-menu" popover="auto" ref={dropdown}>
        <strong title={name || undefined} dir="auto">{name || 'Local profile'}</strong>
        <button type="button" onClick={openSettings}>Settings</button>
      </div>
    </>
  )
}

export function NavigationRail({ screen, onNavigate, profileName }: {
  screen: Screen
  onNavigate: (screen: Screen) => void
  profileName: string
}) {
  return (
    <nav className="rail" aria-label="Main navigation">
      {destinations.map(({ screen: destination, label, icon }) => (
        <button key={destination} type="button" className="nav-button" aria-label={label} title={label}
          aria-current={screen === destination ? 'page' : undefined} onClick={() => onNavigate(destination)}>
          <span aria-hidden="true">{icon}</span>
          <span className="nav-hint" aria-hidden="true">{label}</span>
        </button>
      ))}
      <ProfileMenu name={profileName} onSettings={() => onNavigate('settings')} />
    </nav>
  )
}
