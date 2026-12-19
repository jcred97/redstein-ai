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

function ProfileMenu({ onSettings }: { onSettings: () => void }) {
  const dropdown = React.useRef<HTMLDivElement>(null)

  function openSettings() {
    dropdown.current?.hidePopover()
    onSettings()
  }

  return (
    <>
      <button className="profile-button" type="button" popoverTarget="profile-menu" aria-label="JR profile and settings">
        JR
      </button>
      <div className="profile-menu" id="profile-menu" popover="auto" ref={dropdown}>
        <strong>John Carlo Red</strong>
        <button type="button" onClick={openSettings}>Settings</button>
      </div>
    </>
  )
}

export function NavigationRail({ screen, onNavigate }: {
  screen: Screen
  onNavigate: (screen: Screen) => void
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
      <ProfileMenu onSettings={() => onNavigate('settings')} />
    </nav>
  )
}
