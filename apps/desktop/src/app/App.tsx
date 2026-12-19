import { useState } from 'react'
import { useMotionPreference } from '../shared/hooks/useMotionPreference'
import { NavigationRail, type Screen } from './NavigationRail'
import { CodeIcon } from './CodeIcon'
import { ChatScreen } from '../screens/ChatScreen'
import { FinanceScreen } from '../screens/FinanceScreen'
import { SettingsScreen } from '../screens/SettingsScreen'
import './App.css'

export function App() {
  const [motion, setMotion, animationsEnabled] = useMotionPreference()
  const [screen, setScreen] = useState<Screen>('chat')
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const toggleLabel = sidebarOpen ? 'Collapse chat sidebar' : 'Expand chat sidebar'

  return (
    <>
      <header className="title-bar">
        <img src="./redstein.svg" width="28" height="28" alt="" />
        <span className="wordmark">Redstein</span>
        {screen === 'chat' && (
          <button type="button" className="sidebar-toggle" title={toggleLabel}
            aria-label={toggleLabel} aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(open => !open)}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" aria-hidden="true">
              <rect x="1.5" y="2.5" width="15" height="13" rx="2" />
              <path d="M6.5 3v12" />
            </svg>
          </button>
        )}
      </header>
      <NavigationRail screen={screen} onNavigate={setScreen} />
      <div className={sidebarOpen ? 'workspace' : 'workspace sidebar-collapsed'}>
        {screen === 'desk' && <main><h1>My desk</h1></main>}
        <ChatScreen active={screen === 'chat'} onWorkspaceChange={setScreen} />
        {screen === 'coding' && (
          <main className="coding-placeholder">
            <CodeIcon size={44} />
            <h1>Coding</h1>
          </main>
        )}
        {screen === 'finance' && <FinanceScreen />}
        {screen === 'settings' && <SettingsScreen motion={motion} onMotionChange={setMotion} animationsEnabled={animationsEnabled} />}
      </div>
    </>
  )
}
