import { useLayoutEffect, useRef, useState } from 'react'
import type { Exchange } from '../../bridge/chat'
import type { LocalModelLibrary, RuntimeStatus } from '../../bridge/localModels'
import { isUncensored, type LocalChoice } from '../models/localConnections'
import { isAvailableInCategory, supportsVision } from '../models/useLocalChatModels'

const unavailable = 'Check the selected model in Local settings or choose another local model.'
const busy = 'The local engine is busy. Wait for it to finish and send again.'

function readyForRequest(status: RuntimeStatus, id: string, requireVision: boolean) {
  return status.phase === 'ready' && status.id === id && (!requireVision || status.vision === true)
}

async function checkModel(library: LocalModelLibrary, choice: LocalChoice, requireVision: boolean) {
  const result = await library.list()
  const category = isUncensored(choice.connection) ? 'uncensored' : 'standard'
  const eligible = requireVision ? supportsVision : isAvailableInCategory
  if (!('models' in result) || !result.models.some(model =>
    model.id === choice.model && eligible(model, category))) return
  return result.models
}

type Preparation = { requestId: string; loading: boolean; resume?: () => void }

export function useLocalPreparation(
  active: boolean, chatId: string, question: string,
  exchanges: Exchange[], choice: LocalChoice | undefined, localOnly: boolean,
  projectId?: string, files?: readonly unknown[],
) {
  const current = useRef<Preparation | null>(null)
  const visible = useRef(active)
  const [phase, setPhase] = useState<'idle' | 'checking' | 'loading'>('idle')
  const [error, setError] = useState('')
  const id = choice?.model

  function cancel() {
    const run = current.current
    current.current = null
    setPhase('idle')
    run?.resume?.()
    if (run?.loading && id) void window.localModelLibrary?.cancelLoad?.(id, run.requestId).catch(() => {})
  }

  useLayoutEffect(() => {
    visible.current = active
    if (active) current.current?.resume?.()
  }, [active])

  useLayoutEffect(() => {
    setError('')
    return () => {
      if (current.current) cancel()
    }
  }, [chatId, question, exchanges, id, choice?.connection, localOnly, projectId, files])

  async function prepare(target: LocalChoice, send: () => void, refresh: () => void, requireVision = false) {
    if (current.current || !active || target.model !== id) return
    if (requireVision && projectId !== undefined) return setError('Image understanding is only available in Ask Redstein.')
    const library = window.localModelLibrary
    if (!library) return setError(unavailable)
    const run: Preparation = { requestId: crypto.randomUUID(), loading: false }
    current.current = run
    setError('')
    setPhase('checking')
    try {
      const check = () => Promise.all([library.runtimeStatus(), checkModel(library, target, requireVision)])
      let [status, models] = await check()
      while (current.current === run && !visible.current && models && status.phase === 'ready' &&
          !status.busy && !readyForRequest(status, target.model, requireVision)) {
        await new Promise<void>(resolve => { run.resume = resolve })
        run.resume = undefined
        if (current.current !== run) return
        [status, models] = await check()
      }
      if (current.current !== run) return
      if (!models) return setError(unavailable)
      if (!readyForRequest(status, target.model, requireVision)) {
        if (status.busy || status.phase === 'loading' || status.phase === 'unloading') return setError(busy)
        const previous = status.phase === 'ready' ? status.id : undefined
        if (previous) {
          const name = models.find(model => model.id === previous)?.name ?? 'the current model'
          if (!library.switchModel) return setError(unavailable)
          const destination = target.displayName ?? 'the selected model'
          const action = previous === target.model
            ? `Reload ${destination} with vision`
            : `Unload ${name} and switch to ${destination}${requireVision ? ' with vision' : ''}`
          if (!window.confirm(`${action} to send this message?`)) return
        }
        run.loading = true
        setPhase('loading')
        const vision = requireVision ? true : undefined
        const result = previous
          ? await library.switchModel!(previous, target.model, 'auto', vision, run.requestId)
          : await library.load(target.model, 'auto', vision, run.requestId)
        run.loading = false
        refresh()
        if (current.current !== run) return
        const loadFailed = requireVision
          ? 'Vision is unavailable. Check the model’s projector in Local settings and send again.'
          : 'The model did not finish loading. Send again when ready.'
        if (result.error || !readyForRequest(result, target.model, requireVision)) return setError(result.error || loadFailed)
        const [ready, verified] = await check()
        if (current.current !== run) return
        if (!verified) return setError(unavailable)
        if (!readyForRequest(ready, target.model, requireVision)) return setError(loadFailed)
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
