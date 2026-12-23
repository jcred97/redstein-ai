import { useEffect, useState } from 'react'
import type { LocalModel, LocalModelCategory } from '../../bridge/localModels'
import { useOllamaModels } from '../../shared/hooks/useOllamaModels'
import type { LocalChoice } from './localConnections'
import { isLlama, isUncensored } from './localConnections'
import { ollamaModelLabels, ollamaModelName } from './ollamaModelLabels'

const loadedSlug = 'llama.cpp · loaded'
const defaultSlug = 'llama.cpp · default'

type LibrarySnapshot = { model?: LocalModel; standard?: LocalModel; ready: boolean; error?: string }

function useLibrary(active: boolean, selected?: string, revision = 0, includeStandard = false) {
  const [snapshot, setSnapshot] = useState<LibrarySnapshot>()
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
        let standard: LocalModel | undefined
        if ((id && !model) || includeStandard) {
          const result = await library!.list()
          if (cancelled) return
          if (!('models' in result)) throw new Error()
          model = result.models.find(item => item.id === id)
          if (includeStandard) standard = result.models.find(item =>
            item.redsteinStandard && item.category === 'standard' && item.status === 'available')
        }
        setSnapshot({ model, standard, ready: model?.status === 'available' && status.phase === 'ready' && status.id === id })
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
  }, [active, selected, revision, includeStandard])
  return snapshot
}

export function useLocalChoice(active: boolean, choice?: LocalChoice, includeStandard = false) {
  const llama = isLlama(choice?.connection)
  const snapshot = useLibrary(active && llama, llama ? choice?.model : undefined)
  if (!choice || !llama) return choice
  const model = snapshot?.model?.id === choice.model ? snapshot.model : undefined
  const category = isUncensored(choice.connection) ? 'uncensored' : 'standard'
  const needsLoad = includeStandard && model?.redsteinStandard && model.status === 'available' && model.category === category
    ? `Load ${model.name} in Settings → AI connections → Local to send a message.`
    : 'Load the original model in Settings → Local with the same category to continue.'
  const notice = !snapshot ? 'Checking the llama.cpp model…'
    : snapshot.error ?? (!model || model.category !== category || !snapshot.ready ? needsLoad : undefined)
  return { ...choice, displayName: model?.name ?? 'Library model', notice }
}

export function localLabel(choice: LocalChoice) {
  return isLlama(choice.connection) ? (choice.displayName ?? 'Library model') + ' · llama.cpp'
    : ollamaModelName(choice.model)
}

export function useLocalPicker(active: boolean, category: LocalModelCategory, allowLlama: boolean, includeStandard = false) {
  const ollama = useOllamaModels(active)
  const [revision, setRevision] = useState(0)
  const enabled = active && allowLlama && !!window.localModelLibrary
  const snapshot = useLibrary(enabled, undefined, revision, includeStandard)
  const loaded = enabled && snapshot?.ready && snapshot.model?.category === category ? snapshot.model : undefined
  const standard = enabled && includeStandard && category === 'standard' ? snapshot?.standard : undefined
  const installed = ollama.models && ollamaModelLabels(ollama.models.filter(item => item.category === category))
  const defaultOption = standard && {
    slug: defaultSlug, displayName: standard.name + ' · llama.cpp',
    detail: ['Default', loaded?.id !== standard.id && 'Not loaded', standard.quantization].filter(Boolean).join(' · '),
  }
  const entries = []
  if (defaultOption) entries.push(defaultOption)
  if (loaded && loaded.id !== standard?.id) {
    entries.push({ slug: loadedSlug, displayName: loaded.name + ' · llama.cpp', detail: loaded.quantization })
  }
  return {
    models: entries.length ? [...entries, ...installed ?? []] : installed,
    defaultOption,
    checkingLibrary: enabled && !snapshot,
    loading: (ollama.loading && !entries.length) || (enabled && !snapshot),
    error: snapshot?.error ?? ollama.error,
    selected(choice?: LocalChoice) {
      if (!choice || !isLlama(choice.connection)) return choice?.model
      if (choice.model === standard?.id) return defaultSlug
      if (choice.model === loaded?.id) return loadedSlug
    },
    choose(slug: string, apply?: (next: LocalChoice) => void) {
      if (slug === defaultSlug || slug === loadedSlug) {
        const entry = slug === defaultSlug ? standard : loaded
        if (entry) apply?.({ connection: category === 'standard' ? 'llama-cpp' : 'llama-cpp-uncensored', model: entry.id })
      } else apply?.({ connection: category === 'standard' ? 'ollama' : 'ollama-uncensored', model: slug })
    },
    refresh() {
      ollama.refresh()
      setRevision(value => value + 1)
    },
  }
}
