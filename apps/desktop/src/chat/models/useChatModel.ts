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

export function useChatModel(catalog: ReturnType<typeof useApiCatalog>) {
  const [lastSent, setLastSent] = useState(() => localStorage.getItem(preference) ?? '')
  useEffect(() => {
    const saved = localStorage.getItem(preference) ?? ''
    if (saved && catalog.list && !catalog.list.models.includes(saved)) {
      localStorage.removeItem(preference)
      setLastSent('')
    }
  }, [catalog.list])

  function rememberModel(value: string, effort: string | undefined) {
    if (localStorage.getItem(connectionPreference) || localStorage.getItem(preference)) {
      setLastSent(value)
      localStorage.setItem(preference, value)
    }
    if (effort) saveEffort(value, effort)
  }

  return { lastSent, ...catalog, rememberModel }
}

export function useApiCatalog() {
  const [list, setList] = useState<ModelList | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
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
    let checking = true
    try {
      const status = await window.openAISettings.status()
      if (pending.current !== timer) return
      if ('error' in status || !status.suffix) {
        setList(null)
        setError('error' in status ? status.error : 'Connect your OpenAI API key in Settings → AI connections.')
        return
      }
      checking = false
      const response = await window.listOpenAIModels(refresh)
      if (pending.current !== timer) return
      if ('error' in response) {
        setError(response.error)
        return
      }
      setList(response)
    } catch {
      if (pending.current === timer) setError(checking
        ? 'Could not check the OpenAI API connection. Try again.'
        : 'Could not load models. Please retry.')
    } finally {
      if (pending.current === timer) {
        window.clearTimeout(timer)
        pending.current = null
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    function cancelRequest() {
      if (pending.current !== null) window.clearTimeout(pending.current)
      pending.current = null
    }
    function resetCatalog() {
      cancelRequest()
      setList(null)
      void loadModels()
    }
    void loadModels()
    const unsubscribe = window.onOpenAIModelsChanged?.(resetCatalog)
    return () => {
      cancelRequest()
      unsubscribe?.()
    }
  }, [loadModels])

  return { list, error, loading, loadModels }
}
