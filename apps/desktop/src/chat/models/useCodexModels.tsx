import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ChatGPTModel, ChatGPTModelPreference } from '../../bridge/models'
import type { CodexCatalogResult } from '../../bridge/providers'
import { codingModel, orderedApiModels } from './codingModels'

const errors = {
  unauthorized: 'Sign in to ChatGPT with plan access in Settings → AI connections.',
  unverified: 'Codex requires the verified CLI bundled with Redstein.',
  missing: 'Codex CLI was not found. Check AI connections.',
  busy: 'Codex is busy. Try again shortly.',
  timeout: 'Loading Codex models timed out. Try again.',
  invalid: 'Could not read the Codex catalog. Try again.',
  failed: 'Could not load Codex models. Try again.',
} satisfies Record<Exclude<CodexCatalogResult['status'], 'success'>, string>

type Catalog = {
  models: ChatGPTModel[]
  preference: ChatGPTModelPreference
}

type CatalogChange = (accountKey: string, saved: string | null, models: ChatGPTModel[]) => void

type Snapshot = { catalog?: Catalog; error?: string; loading: boolean }
type CatalogContext = Snapshot & {
  refresh: () => void
  remember: (accountKey: string, model: string, effort?: string) => void
}

const CodingCodex = createContext<CatalogContext | null>(null)

export function CodingCodexProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot>({ loading: true })
  const generation = useRef(0)

  const reload = useCallback(async (refresh: boolean, update?: CodexCatalogResult) => {
    const current = ++generation.current
    function fail(status: keyof typeof errors) {
      if (generation.current === current) setSnapshot(previous => ({
        catalog: status === 'busy' ? previous.catalog : undefined, error: errors[status], loading: false,
      }))
    }
    if (update && update.status !== 'success') return fail(update.status)
    setSnapshot(previous => ({ loading: true, catalog: refresh ? previous.catalog : undefined }))
    try {
      const preference = await window.codexModelPreference.read()
      if (generation.current !== current) return
      if ('error' in preference) return fail('unauthorized')
      const { accountKey, model, efforts } = preference
      if (refresh) setSnapshot(previous => previous.catalog?.preference.accountKey === accountKey
        ? previous : { loading: true })
      let rows = preference.models
      if (update && !rows) return fail('invalid')
      if (refresh || !rows) {
        const result = await window.listCodexModels(refresh)
        if (generation.current !== current) return
        if (result.status !== 'success') return fail(result.status)
        rows = result.models
      }
      const models = rows.map(({ model, displayName, reasoningEfforts, defaultReasoningEffort, speeds }) => ({
        ...codingModel(model, displayName), reasoningEfforts, defaultReasoningEffort, speeds,
      }))
      setSnapshot({ catalog: { models, preference: { accountKey, model, efforts } }, loading: false })
    } catch {
      fail('failed')
    }
  }, [])

  useEffect(() => {
    const initial = generation.current
    queueMicrotask(() => { if (generation.current === initial) void reload(false) })
    const unsubscribe = window.onCodexModelsChanged?.(result => void reload(false, result))
    return () => {
      generation.current++
      unsubscribe?.()
    }
  }, [reload])

  function remember(accountKey: string, model: string, effort?: string) {
    setSnapshot(current => {
      const catalog = current.catalog
      if (catalog?.preference.accountKey !== accountKey || !catalog.models.some(item => item.slug === model)) {
        return current
      }
      const saved = catalog.preference.efforts
      const efforts = effort ? { ...saved, [model]: effort } : saved
      return { ...current, catalog: { ...catalog, preference: { accountKey, model, efforts } } }
    })
  }

  return <CodingCodex.Provider value={{ ...snapshot, remember, refresh: () => reload(true) }}>
    {children}
  </CodingCodex.Provider>
}

export function useCodexCatalog() {
  return useContext(CodingCodex)?.catalog
}

export function useRememberCodexModel() {
  const context = useContext(CodingCodex)
  if (!context) throw new Error('Coding models require CodingCodexProvider.')
  return context.remember
}

export function useOrderedApiModels(slugs?: string[]) {
  const models = useCodexCatalog()?.models
  return useMemo(() => slugs && orderedApiModels(slugs, models), [slugs, models])
}

export function useCodexModels(disabled: boolean, onCatalog: CatalogChange) {
  const context = useContext(CodingCodex)
  if (!context) throw new Error('Coding models require CodingCodexProvider.')
  const { catalog, error, loading, refresh, remember } = context
  const notify = useEffectEvent(onCatalog)
  useEffect(() => {
    if (!disabled) notify(catalog?.preference.accountKey ?? '', catalog?.preference.model ?? null, catalog?.models ?? [])
  }, [catalog, disabled])

  return {
    models: catalog?.models,
    preference: catalog?.preference,
    error: error ?? '',
    loading,
    checking: loading,
    refresh,
    remember,
  }
}
