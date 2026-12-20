import { useEffect, useState } from 'react'
import type { Speed } from '../../bridge/models'

const apiPrefix = 'speed.openai-api.'

export function useSpeed(connection: string | undefined, accountKey: string | undefined,
  model: string | undefined, supported: Speed[] | undefined) {
  const api = connection === 'openai-api'
  const key = model && connection && (api || accountKey)
    ? api ? apiPrefix + model : `speed.${connection}.${accountKey}.${model}`
    : undefined
  const storage = api ? sessionStorage : localStorage
  const [selections, setSelections] = useState<Record<string, Speed>>({})
  const speeds: Speed[] = ['normal']
  if (key && supported?.length) {
    if (supported.includes('fast')) speeds.push('fast')
    if (supported.includes('ultrafast')) speeds.push('ultrafast')
  }
  const saved = key && (selections[key] ?? storage.getItem(key))
  const speed = speeds.find(value => value === saved) ?? 'normal'
  if (key && speeds.length > 1 && selections[key] !== speed) {
    setSelections({ ...selections, [key]: speed })
  }

  useEffect(() => window.onOpenAIModelsChanged?.(() => {
    for (const name of Object.keys(sessionStorage)) {
      if (name.startsWith(apiPrefix)) sessionStorage.removeItem(name)
    }
    setSelections(current => Object.fromEntries(Object.entries(current).filter(([name]) => !name.startsWith(apiPrefix))))
  }), [])

  function chooseSpeed(value: Speed) {
    if (!key || speeds.length === 1 || !speeds.includes(value)) return
    setSelections({ ...selections, [key]: value })
    storage.setItem(key, value)
  }

  return { speeds, speed, chooseSpeed }
}
