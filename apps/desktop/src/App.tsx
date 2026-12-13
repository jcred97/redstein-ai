import { useState } from 'react'
import { NavigationRail, type Screen } from './components/NavigationRail'
import { ChatScreen } from './screens/ChatScreen'
import { FinanceScreen } from './screens/FinanceScreen'
import { ProviderSettings } from './screens/ProviderSettings'
import './App.css'

export function App() {
  const [screen, setScreen] = useState<Screen>('chat')

  return (
    <>
      <header className="title-bar">
        <span className="monogram" aria-hidden="true">R</span>
        <span className="wordmark">Redstein</span>
      </header>
      <NavigationRail screen={screen} onNavigate={setScreen} />
      <div className="workspace">
        {screen === 'desk' && <main><h1>My desk</h1></main>}
        <ChatScreen active={screen === 'chat'} />
        {screen === 'finance' && <FinanceScreen />}
        {screen === 'settings' && <ProviderSettings />}
      </div>
    </>
  )
}
