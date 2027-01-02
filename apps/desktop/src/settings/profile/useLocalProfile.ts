import { useEffect, useState } from 'react'
import type { LocalProfile } from '../../bridge/profile'
import { profileName } from './useProfileName'

export function useLocalProfile(onNameChange?: (name: string) => void) {
  const [draft, setDraft] = useState<LocalProfile | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const result = await window.localProfile.load()
        if (!active) return
        if ('error' in result) setError(result.error)
        else {
          setDraft(result.profile)
          onNameChange?.(profileName(result.profile))
        }
      } catch {
        if (active) setError('Could not load your profile.')
      }
    }
    void load()
    return () => { active = false }
  }, [attempt, onNameChange])

  function retry() {
    setError('')
    setAttempt(value => value + 1)
  }

  function edit(field: keyof LocalProfile, value: string) {
    if (!draft || saving) return
    setDraft({ ...draft, [field]: value })
    setSaved(false)
    setError('')
  }

  async function save() {
    if (!draft || saving) return
    setSaving(true)
    setError('')
    setSaved(false)
    try {
      const result = await window.localProfile.save(draft)
      if ('error' in result) setError(result.error)
      else {
        setDraft(result.profile)
        onNameChange?.(profileName(result.profile))
        setSaved(true)
      }
    } catch {
      setError('Could not save your profile. Try again.')
    } finally {
      setSaving(false)
    }
  }

  return { draft, edit, save, retry, saving, error, saved }
}
