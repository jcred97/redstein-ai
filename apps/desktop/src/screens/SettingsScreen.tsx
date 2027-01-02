import { useEffect, useRef, useState } from 'react'
import { AppearanceSettings, type AppearanceSettingsProps } from '../settings/appearance/AppearanceSettings'
import { ProfileSettings } from '../settings/profile/ProfileSettings'
import { AIConnections } from '../settings/providers/AIConnections'
import '@fontsource-variable/geist'
import './SettingsScreen.css'

const sections = ['Profile', 'AI connections', 'Appearance'] as const

type SettingsProps = AppearanceSettingsProps & { onProfileNameChange: (name: string) => void }

export function SettingsScreen({ onProfileNameChange, ...appearance }: SettingsProps) {
  const [section, setSection] = useState<typeof sections[number]>('AI connections')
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
      <section className="settings-content">
        <h1 id="settings-title" tabIndex={-1} ref={heading}>{section}</h1>
        {section === 'AI connections' && <AIConnections />}
        {section === 'Profile' && <ProfileSettings onNameChange={onProfileNameChange} />}
        {section === 'Appearance' && <AppearanceSettings {...appearance} />}
      </section>
    </main>
  )
}
