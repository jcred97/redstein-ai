import { useLayoutEffect, useState } from 'react'

export type MotionPreference = 'enabled' | 'system' | 'disabled'
const key = 'redstein.motion'

export function useMotionPreference() {
  const [motion, setMotion] = useState<MotionPreference>(() => {
    const saved = localStorage.getItem(key)
    return saved === 'enabled' || saved === 'disabled' ? saved : 'system'
  })

  const [system] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)'))
  const [reduced, setReduced] = useState(system?.matches ?? false)
  const enabled = motion === 'system' ? !reduced : motion === 'enabled'

  useLayoutEffect(() => {
    if (!system) return
    const update = () => setReduced(system.matches)
    system.addEventListener('change', update)
    return () => system.removeEventListener('change', update)
  }, [system])

  useLayoutEffect(() => {
    if (motion === 'system') localStorage.removeItem(key)
    else localStorage.setItem(key, motion)
  }, [motion])

  useLayoutEffect(() => {
    const root = document.documentElement
    root.dataset.motion = enabled ? 'enabled' : 'disabled'
    return () => { delete root.dataset.motion }
  }, [enabled])

  return [motion, setMotion, enabled] as const
}

export function motionEnabled() {
  return document.documentElement.dataset.motion === 'enabled'
}
