import { useEffect, useState } from 'react'
import type { LocalModel, LocalModelCategory } from '../../bridge/localModels'
import { localModelName } from '../../shared/modelName'
import type { LocalChoice } from './localConnections'
import { isUncensored } from './localConnections'

type LibrarySnapshot = { selected?: string; model?: LocalModel; models?: LocalModel[]; ready: boolean; busy?: boolean; error?: string }

export function isAvailableInCategory(model: LocalModel, category: LocalModelCategory) {
  return model.category === category && model.status === 'available'
}

export function findAskDefault(models: LocalModel[], category: LocalModelCategory) {
  return models.find(model => isAvailableInCategory(model, category) &&
    (category === 'standard' ? model.redsteinStandard : model.redsteinUncensored) === true)
}

function useLibrary(active: boolean, selected?: string, revision = 0, includeLibrary = false) {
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
        if ((id && !model) || includeLibrary) {
          const result = await library!.list()
          if (cancelled) return
          if (!('models' in result)) throw new Error()
          model = result.models.find(item => item.id === id)
          if (includeLibrary) models = result.models
        }
        busy = status.phase === 'loading' || status.phase === 'unloading'
        setSnapshot({ selected, model, models, busy, ready: model?.status === 'available' && status.phase === 'ready' && status.id === id })
      } catch {
        if (!cancelled) setSnapshot({ selected, ready: false, error: 'Could not check the llama.cpp model in Local settings.' })
      }
      if (!cancelled && selected) timer = window.setTimeout(check, busy ? 500 : 5000)
    }
    void check()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [active, selected, revision, includeLibrary])
  return snapshot?.selected === selected ? snapshot : undefined
}

export function useLocalChoice(active: boolean, choice?: LocalChoice, includeLibrary = false, revision = 0) {
  const snapshot = useLibrary(active && !!choice?.model, choice?.model, revision)
  if (!choice?.model) return choice
  const model = snapshot?.model?.id === choice.model ? snapshot.model : undefined
  const category = isUncensored(choice.connection) ? 'uncensored' : 'standard'
  const eligible = includeLibrary && !!model && isAvailableInCategory(model, category)
  const checking = !snapshot || (eligible && !!snapshot.busy)
  const autoLoad = eligible && !checking
  const ready = snapshot?.ready && model?.category === category
  let notice = snapshot?.error
  if (!snapshot && !includeLibrary) notice = 'Checking the llama.cpp model…'
  if (snapshot && !notice && !eligible && !ready) {
    notice = includeLibrary ? 'Choose another local model or check the selected model in Settings → Local.'
      : 'Load the original model in Settings → Local with the same category to continue.'
  }
  return { ...choice, displayName: model ? localModelName(model) : 'Library model', notice, autoLoad, checking }
}

export function localLabel(choice: LocalChoice) {
  return choice.displayName ?? 'Library model'
}

function localOption(model: LocalModel) {
  return { slug: model.id, displayName: localModelName(model), fullName: model.name }
}

export function useLocalPicker(active: boolean, category: LocalModelCategory, allowLlama: boolean, includeLibrary = false) {
  const [revision, setRevision] = useState(0)
  const enabled = active && allowLlama && !!window.localModelLibrary
  const snapshot = useLibrary(enabled, undefined, revision, includeLibrary)
  const loaded = enabled && snapshot?.ready && snapshot.model?.category === category ? snapshot.model : undefined
  const preferred = enabled && includeLibrary && snapshot?.models ? findAskDefault(snapshot.models, category) : undefined
  const entries = enabled && includeLibrary
    ? snapshot?.models?.filter(model => isAvailableInCategory(model, category) && model.id !== preferred?.id) ?? []
    : loaded ? [loaded] : []
  if (preferred) entries.unshift(preferred)
  return {
    models: enabled && !snapshot ? undefined : entries.map(localOption),
    defaultOption: preferred && localOption(preferred),
    checkingLibrary: enabled && !snapshot,
    loading: enabled && !snapshot,
    error: snapshot?.error,
    selected(choice?: LocalChoice) {
      return choice?.model
    },
    choose(slug: string, apply?: (next: LocalChoice) => void) {
      const entry = entries.find(model => model.id === slug)
      if (entry) apply?.({ connection: category === 'standard' ? 'llama-cpp' : 'llama-cpp-uncensored', model: entry.id })
    },
    refresh() {
      setRevision(value => value + 1)
    },
  }
}
