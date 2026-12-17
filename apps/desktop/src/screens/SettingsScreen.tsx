import { useEffect, useRef, useState } from 'react'
import { AppearanceSettings, type AppearanceSettingsProps } from '../settings/appearance/AppearanceSettings'
import { ProfileSettings } from '../settings/profile/ProfileSettings'
import { ChatGPTConnectionCard } from '../settings/providers/ChatGPTConnectionCard'
import { OpenAIAPICard } from '../settings/providers/OpenAIAPICard'
import '@fontsource-variable/geist'
import './SettingsScreen.css'

const sections = ['Profile', 'AI providers', 'Appearance'] as const

export function SettingsScreen(appearance: AppearanceSettingsProps) {
  const [section, setSection] = useState<typeof sections[number]>('AI providers')
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [section])

  return (
    <main className="settings-layout" aria-labelledby="settings-title">
      <nav className="settings-sections" aria-label="Settings sections">
        {sections.map(item => (
          <button key={item} type="button" aria-current={section === item ? 'page' : undefined}
            onClick={() => setSection(item)}>{item}</button>
        ))}
      </nav>
      <section className="provider-settings">
        <h1 id="settings-title" tabIndex={-1} ref={heading}>{section}</h1>
        {section === 'AI providers' && (
          <>
            <ChatGPTConnectionCard />
            <OpenAIAPICard />
          </>
        )}
        {section === 'Profile' && <ProfileSettings />}
        {section === 'Appearance' && <AppearanceSettings {...appearance} />}
      </section>
    </main>
  )
}
