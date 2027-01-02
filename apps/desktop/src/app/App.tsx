import { useState } from 'react'
import type { ChatSummary } from '../bridge/chat'
import { useMotionPreference } from '../shared/hooks/useMotionPreference'
import { NavigationRail, type Screen } from './NavigationRail'
import { FileViewer } from '../documents/viewer/FileViewer'
import { CodingScreen } from '../screens/CodingScreen'
import { CodingApiProvider } from '../chat/models/useCodingApiModels'
import { CodingCodexProvider } from '../chat/models/useCodexModels'
import { ChatScreen } from '../screens/ChatScreen'
import { FinanceScreen } from '../screens/FinanceScreen'
import { SettingsScreen } from '../screens/SettingsScreen'
import { FirstLaunchSetup } from '../settings/providers/FirstLaunchSetup'
import { useProfileName } from '../settings/profile/useProfileName'
import './App.css'

export function App() {
  const [motion, setMotion, animationsEnabled] = useMotionPreference()
  const { name, setName } = useProfileName()
  const [screen, setScreen] = useState<Screen>('chat')
  const [movedChat, setMovedChat] = useState<ChatSummary>()
  const [chatSidebarOpen, setChatSidebarOpen] = useState(true)
  const [codingSidebarOpen, setCodingSidebarOpen] = useState(true)
  const sidebarOpen = screen === 'coding' ? codingSidebarOpen : chatSidebarOpen
  const setSidebarOpen = screen === 'coding' ? setCodingSidebarOpen : setChatSidebarOpen
  const toggleLabel = `${sidebarOpen ? 'Collapse' : 'Expand'} ${screen} sidebar`

  return (
    <>
      <header className="title-bar">
        <img src="./redstein.svg" width="28" height="28" alt="" />
        <span className="wordmark">Redstein</span>
        {(screen === 'chat' || screen === 'coding') && (
          <button type="button" className="sidebar-toggle" title={toggleLabel}
            aria-label={toggleLabel} aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(open => !open)}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" aria-hidden="true">
              <rect x="1.5" y="2.5" width="15" height="13" rx="2" />
              <path d="M6.5 3v12" />
            </svg>
          </button>
        )}
      </header>
      <NavigationRail screen={screen} onNavigate={setScreen} profileName={name} />
      <FirstLaunchSetup />
      <div className={chatSidebarOpen ? 'workspace' : 'workspace sidebar-collapsed'}>
        <FileViewer active={screen === 'desk'} />
        <CodingCodexProvider>
          <CodingApiProvider>
            <ChatScreen active={screen === 'chat'} sidebarOpen={chatSidebarOpen} onMovedToCoding={chat => {
              setMovedChat(chat)
              setScreen('coding')
            }} />
            <CodingScreen active={screen === 'coding'} sidebarOpen={codingSidebarOpen} movedChat={movedChat} />
          </CodingApiProvider>
        </CodingCodexProvider>
        {screen === 'finance' && <FinanceScreen />}
        {screen === 'settings' && (
          <SettingsScreen motion={motion} onMotionChange={setMotion} animationsEnabled={animationsEnabled}
            onProfileNameChange={setName} />
        )}
      </div>
    </>
  )
}
