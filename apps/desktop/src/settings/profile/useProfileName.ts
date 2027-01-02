import { useEffect, useState } from 'react'
import type { LocalProfile } from '../../bridge/profile'

export function profileName(profile: LocalProfile) {
  return (profile.fullName.trim() || profile.preferredName.trim()).replace(/\s+/g, ' ')
}

export function useProfileName() {
  const [name, setName] = useState<string>()

  useEffect(() => {
    let active = true
    window.localProfile?.load().then(result => {
      if (active && 'profile' in result) {
        setName(current => current ?? profileName(result.profile))
      }
    }).catch(() => {
      if (active) setName(current => current ?? '')
    })
    return () => { active = false }
  }, [])

  return { name: name ?? '', setName }
}
