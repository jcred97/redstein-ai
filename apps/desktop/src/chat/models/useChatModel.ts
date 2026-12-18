import { useCallback, useEffect, useRef, useState } from 'react'
import type { ModelList } from '../../bridge/models'

export const connectionPreference = 'chat.connection'
const preference = 'openai.chatModel'
const effortPreference = (model: string) => `openai.reasoningEffort.${model}`

export function savedEffort(model: string) {
  return localStorage.getItem(effortPreference(model)) ?? undefined
}

export type ChatModelSelection = ReturnType<typeof useChatModel>

export function useChatModel(active: boolean) {
  const [lastSent, setLastSent] = useState(() => localStorage.getItem(preference) ?? '')
  const [list, setList] = useState<ModelList | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const pending = useRef<number | null>(null)

  function rememberModel(value: string, effort: string | undefined) {
    if (localStorage.getItem(connectionPreference) || localStorage.getItem(preference)) {
      setLastSent(value)
      localStorage.setItem(preference, value)
    }
    if (effort) {
      localStorage.setItem(effortPreference(value), effort)
    }
  }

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
      const saved = localStorage.getItem(preference) ?? ''
      if (saved && !response.models.includes(saved)) {
        localStorage.removeItem(preference)
        setLastSent('')
      }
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
  }, [])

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

  return { lastSent, list, error, loading, rememberModel, loadModels }
}
