import { useLayoutEffect, useRef, useState } from 'react'
import type { Exchange } from '../../bridge/chat'
import type { LocalModelLibrary } from '../../bridge/localModels'
import { isUncensored, type LocalChoice } from '../models/localConnections'
import { isAvailableInCategory } from '../models/useLocalChatModels'

const unavailable = 'Check the selected model in Local settings or choose another local model.'
const busy = 'The local engine is busy. Wait for it to finish and send again.'

async function checkModel(library: LocalModelLibrary, choice: LocalChoice) {
  const result = await library.list()
  const category = isUncensored(choice.connection) ? 'uncensored' : 'standard'
  if (!('models' in result) || !result.models.some(model =>
    model.id === choice.model && isAvailableInCategory(model, category))) return
  return result.models
}

type Preparation = { loading: boolean }

export function useLocalPreparation(
  active: boolean, chatId: string, question: string,
  exchanges: Exchange[], choice: LocalChoice | undefined, localOnly: boolean,
  projectId?: string, files?: readonly unknown[],
) {
  const current = useRef<Preparation | null>(null)
  const [phase, setPhase] = useState<'idle' | 'checking' | 'loading'>('idle')
  const [error, setError] = useState('')
  const id = choice?.model

  function cancel() {
    const run = current.current
    current.current = null
    setPhase('idle')
    if (run?.loading && id) void window.localModelLibrary?.cancelLoad?.(id).catch(() => {})
  }

  useLayoutEffect(() => {
    setError('')
    return () => {
      if (current.current) cancel()
    }
  }, [active, chatId, question, exchanges, id, choice?.connection, localOnly, projectId, files])

  async function prepare(target: LocalChoice, send: () => void, refresh: () => void) {
    if (current.current || !active || target.model !== id) return
    const library = window.localModelLibrary
    if (!library) return setError(unavailable)
    const run = { loading: false }
    current.current = run
    setError('')
    setPhase('checking')
    try {
      const [status, models] = await Promise.all([library.runtimeStatus(), checkModel(library, target)])
      if (current.current !== run) return
      if (!models) return setError(unavailable)
      if (status.busy || status.phase === 'loading' || status.phase === 'unloading') return setError(busy)
      if (status.phase !== 'ready' || status.id !== target.model) {
        const previous = status.phase === 'ready' ? status.id : undefined
        if (previous) {
          const name = models.find(model => model.id === previous)?.name ?? 'the current model'
          if (!library.switchModel) return setError(unavailable)
          if (!window.confirm(`Unload ${name} and switch to ${target.displayName} to send this message?`)) return
        }
        run.loading = true
        setPhase('loading')
        const result = previous
          ? await library.switchModel!(previous, target.model, 'auto')
          : await library.load(target.model, 'auto')
        run.loading = false
        refresh()
        if (current.current !== run) return
        if (result.error || result.phase !== 'ready' || result.id !== target.model) {
          return setError(result.error || 'The model did not finish loading. Send again when ready.')
        }
        const [ready, verified] = await Promise.all([library.runtimeStatus(), checkModel(library, target)])
        if (current.current !== run) return
        if (!verified || ready.phase !== 'ready' || ready.id !== target.model) return setError(unavailable)
        if (ready.busy) return setError(busy)
      }
      current.current = null
      setPhase('idle')
      send()
    } catch {
      if (current.current === run) setError('Could not prepare the local model. Check Local settings and send again.')
    } finally {
      if (current.current === run) {
        current.current = null
        setPhase('idle')
      }
    }
  }

  return { phase, error, prepare, cancel }
}
