import { useCallback, useEffect, useRef, useState } from 'react'
import type { ModelList } from '../../bridge/models'

export const connectionPreference = 'chat.connection'
const preference = 'openai.chatModel'
const effortPreference = (model: string) => `openai.reasoningEffort.${model}`

export function savedEffort(model: string) {
  return localStorage.getItem(effortPreference(model)) ?? undefined
}

export function saveEffort(model: string, effort: string) {
  localStorage.setItem(effortPreference(model), effort)
}

export function resolveEffort(levels: string[], selected?: string, fallback?: string) {
  if (selected && levels.includes(selected)) return selected
  if (fallback && levels.includes(fallback)) return fallback
  return levels.includes('medium') ? 'medium' : levels[0]
}

export type ChatModelSelection = ReturnType<typeof useChatModel>

export function useChatModel(active: boolean) {
  const [lastSent, setLastSent] = useState(() => localStorage.getItem(preference) ?? '')
  const verifyPreference = useCallback((response: ModelList) => {
    const saved = localStorage.getItem(preference) ?? ''
    if (saved && !response.models.includes(saved)) {
      localStorage.removeItem(preference)
      setLastSent('')
    }
  }, [])
  const catalog = useApiCatalog(active, verifyPreference)

  function rememberModel(value: string, effort: string | undefined) {
    if (localStorage.getItem(connectionPreference) || localStorage.getItem(preference)) {
      setLastSent(value)
      localStorage.setItem(preference, value)
    }
    if (effort) saveEffort(value, effort)
  }

  return { lastSent, ...catalog, rememberModel }
}

export function useApiCatalog(active: boolean, onLoaded?: (response: ModelList) => void) {
  const [list, setList] = useState<ModelList | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const pending = useRef<number | null>(null)

  const loadModels = useCallback(async (refresh = false) => {
    if (pending.current !== null) return
    setLoading(true)
    setError('')
    const timer = window.setTimeout(() => {
      pending.current = null
      setLoading(false)
      setError('Loading models timed out. Please retry.')
    }, 30000)
    pending.current = timer
    try {
      const response = await window.listOpenAIModels(refresh)
      if (pending.current !== timer) return
      if ('error' in response) {
        setError(response.error)
        return
      }
      onLoaded?.(response)
      setList(response)
    } catch {
      if (pending.current === timer) setError('Could not load models. Please retry.')
    } finally {
      if (pending.current === timer) {
        window.clearTimeout(timer)
        pending.current = null
        setLoading(false)
      }
    }
  }, [onLoaded])

  useEffect(() => {
    function cancelRequest() {
      if (pending.current !== null) window.clearTimeout(pending.current)
      pending.current = null
    }
    function resetCatalog() {
      cancelRequest()
      setList(null)
      setError('')
      setLoading(false)
    }
    if (!active) resetCatalog()
    const unsubscribe = window.onOpenAIModelsChanged?.(resetCatalog)
    return () => {
      cancelRequest()
      unsubscribe?.()
    }
  }, [active])

  return { list, error, loading, loadModels }
}
