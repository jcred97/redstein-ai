import React from 'react'
import './NavigationRail.css'

export type Screen = 'desk' | 'chat' | 'settings'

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

function NavButton({ screen, current, onClick }: {
  screen: 'desk' | 'chat'
  current: boolean
  onClick: () => void
}) {
  const label = screen === 'desk' ? 'My desk' : 'Ask Redstein'
  return (
    <button type="button" className="nav-button" aria-label={label} title={label}
      aria-current={current ? 'page' : undefined} onClick={onClick}>
      <span aria-hidden="true">{screen === 'desk' ? '\uE80F' : '\uE8BD'}</span>
      <span className="nav-hint" aria-hidden="true">{label}</span>
    </button>
  )
}

export function NavigationRail({ screen, onNavigate }: {
  screen: Screen
  onNavigate: (screen: Screen) => void
}) {
  return (
    <nav className="rail" aria-label="Main navigation">
      <NavButton screen="desk" current={screen === 'desk'} onClick={() => onNavigate('desk')} />
      <NavButton screen="chat" current={screen === 'chat'} onClick={() => onNavigate('chat')} />
      <ProfileMenu onSettings={() => onNavigate('settings')} />
    </nav>
  )
}
