import { useCallback, useEffect, useRef, useState } from 'react'
import type { ModelList } from '../../bridge/models'

const preference = 'openai.chatModel'
const effortPreference = (model: string) => `openai.reasoningEffort.${model}`

export type ChatModelSelection = ReturnType<typeof useChatModel>

export function useChatModel(active: boolean) {
  const [lastSent, setLastSent] = useState(() => localStorage.getItem(preference) ?? '')
  const [lastEfforts, setLastEfforts] = useState<Record<string, string>>({})
  const [list, setList] = useState<ModelList | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const pending = useRef<number | null>(null)

  function rememberModel(value: string, effort: string | undefined) {
    setLastSent(value)
    localStorage.setItem(preference, value)
    if (effort) {
      setLastEfforts(previous => ({ ...previous, [value]: effort }))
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
      const efforts: Record<string, string> = {}
      for (const model of response.models) {
        const choices = response.reasoning_efforts[model] ?? []
        if (!choices.length) continue
        const savedEffort = localStorage.getItem(effortPreference(model))
        if (savedEffort && choices.includes(savedEffort)) efforts[model] = savedEffort
      }
      setLastEfforts(efforts)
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
    const unsubscribe = window.onOpenAIModelsChanged?.(() => {
      cancelRequest()
      setList(null)
      setError('')
      setLoading(false)
      if (active) void loadModels()
    })
    if (active) void loadModels()
    return () => {
      cancelRequest()
      unsubscribe?.()
    }
  }, [active, loadModels])

  return { lastSent, lastEfforts, list, error, loading, rememberModel, loadModels }
}
