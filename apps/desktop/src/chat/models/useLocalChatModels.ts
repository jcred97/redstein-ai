import { useEffect, useState } from 'react'
import type { LocalModel, LocalModelCategory } from '../../bridge/localModels'
import type { LocalChoice } from './localConnections'
import { isUncensored } from './localConnections'

const loadedSlug = 'llama.cpp · loaded'
const defaultSlug = 'llama.cpp · default'

type LibrarySnapshot = { model?: LocalModel; models?: LocalModel[]; ready: boolean; busy?: boolean; error?: string }

export function isAskDefault(model: LocalModel, category: LocalModelCategory) {
  return model.category === category && model.status === 'available' &&
    (category === 'standard' ? model.redsteinStandard : model.redsteinUncensored) === true
}

export function findAskDefault(models: LocalModel[], category: LocalModelCategory) {
  return models.find(model => isAskDefault(model, category))
}

function useLibrary(active: boolean, selected?: string, revision = 0, includeDefaults = false) {
  const [snapshot, setSnapshot] = useState<LibrarySnapshot>()
  useEffect(() => {
    const library = window.localModelLibrary
    setSnapshot(undefined)
    if (!active || !library) return
    let cancelled = false
    let timer: number | undefined
    let model: LocalModel | undefined
    async function check() {
      let busy = false
      try {
        const status = await library!.runtimeStatus()
        if (cancelled) return
        const id = selected ?? (status.phase === 'ready' ? status.id : undefined)
        let models: LocalModel[] | undefined
        if ((id && !model) || includeDefaults) {
          const result = await library!.list()
          if (cancelled) return
          if (!('models' in result)) throw new Error()
          model = result.models.find(item => item.id === id)
          if (includeDefaults) models = result.models
        }
        busy = status.phase === 'loading' || status.phase === 'unloading'
        setSnapshot({ model, models, busy, ready: model?.status === 'available' && status.phase === 'ready' && status.id === id })
      } catch {
        if (!cancelled) setSnapshot({ ready: false, error: 'Could not check the llama.cpp model in Local settings.' })
      }
      if (!cancelled && selected) timer = window.setTimeout(check, busy ? 500 : 5000)
    }
    void check()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [active, selected, revision, includeDefaults])
  return snapshot
}

export function useLocalChoice(active: boolean, choice?: LocalChoice, includeDefaults = false, revision = 0) {
  const snapshot = useLibrary(active && !!choice?.model, choice?.model, revision)
  if (!choice?.model) return choice
  const model = snapshot?.model?.id === choice.model ? snapshot.model : undefined
  const category = isUncensored(choice.connection) ? 'uncensored' : 'standard'
  const eligible = includeDefaults && model && isAskDefault(model, category)
  const autoLoad = !!eligible && !snapshot?.busy
  const needsLoad = eligible
    ? snapshot?.busy ? 'Waiting for the local model to finish loading or unloading…' : `${model.name} will load when you send.`
    : 'Load the original model in Settings → Local with the same category to continue.'
  const notice = !snapshot ? 'Checking the llama.cpp model…'
    : snapshot.error ?? (!model || model.category !== category || !snapshot.ready ? needsLoad : undefined)
  return { ...choice, displayName: model?.name ?? 'Library model', notice, autoLoad }
}

export function localLabel(choice: LocalChoice) {
  return (choice.displayName ?? 'Library model') + ' · llama.cpp'
}

export function useLocalPicker(active: boolean, category: LocalModelCategory, allowLlama: boolean, includeDefaults = false) {
  const [revision, setRevision] = useState(0)
  const enabled = active && allowLlama && !!window.localModelLibrary
  const snapshot = useLibrary(enabled, undefined, revision, includeDefaults)
  const loaded = enabled && snapshot?.ready && snapshot.model?.category === category ? snapshot.model : undefined
  const preferred = enabled && includeDefaults && snapshot?.models ? findAskDefault(snapshot.models, category) : undefined
  const defaultOption = preferred && {
    slug: defaultSlug, displayName: preferred.name + ' · llama.cpp',
    detail: ['Default', loaded?.id !== preferred.id && 'Not loaded', preferred.quantization].filter(Boolean).join(' · '),
  }
  const entries = []
  if (defaultOption) entries.push(defaultOption)
  if (loaded && loaded.id !== preferred?.id) {
    entries.push({ slug: loadedSlug, displayName: loaded.name + ' · llama.cpp', detail: loaded.quantization })
  }
  return {
    models: enabled && !snapshot ? undefined : entries,
    defaultOption,
    checkingLibrary: enabled && !snapshot,
    loading: enabled && !snapshot,
    error: snapshot?.error,
    selected(choice?: LocalChoice) {
      if (!choice) return
      if (choice.model === preferred?.id) return defaultSlug
      if (choice.model === loaded?.id) return loadedSlug
    },
    choose(slug: string, apply?: (next: LocalChoice) => void) {
      const entry = slug === defaultSlug ? preferred : slug === loadedSlug ? loaded : undefined
      if (entry) apply?.({ connection: category === 'standard' ? 'llama-cpp' : 'llama-cpp-uncensored', model: entry.id })
    },
    refresh() {
      setRevision(value => value + 1)
    },
  }
}
