import { useEffect, useState } from 'react'
import type { LocalModel, LocalModelCategory } from '../../bridge/localModels'
import { useOllamaModels } from '../../shared/hooks/useOllamaModels'
import type { LocalChoice } from './localConnections'
import { isLlama, isUncensored } from './localConnections'
import { ollamaModelLabels, ollamaModelName } from './ollamaModelLabels'

const loadedSlug = 'llama.cpp · loaded'

function useLibrary(active: boolean, selected?: string, revision = 0) {
  const [snapshot, setSnapshot] = useState<{ model?: LocalModel; ready: boolean; error?: string }>()
  useEffect(() => {
    const library = window.localModelLibrary
    setSnapshot(undefined)
    if (!active || !library) return
    let cancelled = false
    let timer: number | undefined
    let model: LocalModel | undefined
    async function check() {
      try {
        const status = await library!.runtimeStatus()
        if (cancelled) return
        const id = selected ?? (status.phase === 'ready' ? status.id : undefined)
        if (id && !model) {
          const result = await library!.list()
          if (cancelled) return
          if (!('models' in result)) throw new Error()
          model = result.models.find(item => item.id === id)
        }
        setSnapshot({ model, ready: model?.status === 'available' && status.phase === 'ready' && status.id === id })
      } catch {
        if (!cancelled) setSnapshot({ ready: false, error: 'Could not check the llama.cpp model in Local settings.' })
      }
      if (!cancelled && selected) timer = window.setTimeout(check, 5000)
    }
    void check()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [active, selected, revision])
  return snapshot
}

export function useLocalChoice(active: boolean, choice?: LocalChoice) {
  const llama = isLlama(choice?.connection)
  const snapshot = useLibrary(active && llama, llama ? choice?.model : undefined)
  if (!choice || !llama) return choice
  const model = snapshot?.model?.id === choice.model ? snapshot.model : undefined
  const category = isUncensored(choice.connection) ? 'uncensored' : 'standard'
  const notice = !snapshot ? 'Checking the llama.cpp model…'
    : snapshot.error ?? (!model || model.category !== category || !snapshot.ready
      ? 'Load the original model in Settings → Local with the same category to continue.' : undefined)
  return { ...choice, displayName: model?.name ?? 'Library model', notice }
}

export function localLabel(choice: LocalChoice) {
  return isLlama(choice.connection) ? (choice.displayName ?? 'Library model') + ' · llama.cpp'
    : ollamaModelName(choice.model)
}

export function useLocalPicker(active: boolean, category: LocalModelCategory, allowLlama: boolean) {
  const ollama = useOllamaModels(active)
  const [revision, setRevision] = useState(0)
  const enabled = active && allowLlama && !!window.localModelLibrary
  const snapshot = useLibrary(enabled, undefined, revision)
  const loaded = enabled && snapshot?.ready && snapshot.model?.category === category ? snapshot.model : undefined
  const installed = ollama.models && ollamaModelLabels(ollama.models.filter(item => item.category === category))
  const models = loaded
    ? [{ slug: loadedSlug, displayName: loaded.name + ' · llama.cpp', detail: loaded.quantization }, ...installed ?? []]
    : installed
  return {
    models,
    loading: (ollama.loading && !loaded) || (enabled && !snapshot),
    error: snapshot?.error ?? ollama.error,
    selected: (choice?: LocalChoice) => isLlama(choice?.connection)
      ? loaded && loaded.id === choice?.model ? loadedSlug : undefined : choice?.model,
    choose(slug: string, apply?: (next: LocalChoice) => void) {
      if (slug === loadedSlug) {
        if (loaded) apply?.({ connection: category === 'standard' ? 'llama-cpp' : 'llama-cpp-uncensored', model: loaded.id })
      } else apply?.({ connection: category === 'standard' ? 'ollama' : 'ollama-uncensored', model: slug })
    },
    refresh() {
      ollama.refresh()
      setRevision(value => value + 1)
    },
  }
}
