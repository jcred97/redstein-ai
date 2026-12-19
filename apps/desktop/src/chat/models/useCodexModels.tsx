import { createContext, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ChatGPTModel } from '../../bridge/models'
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
  preference: { accountKey: string; model: string | null }
}

type CatalogChange = (accountKey: string, saved: string | null, models: ChatGPTModel[]) => void

type Snapshot = { catalog?: Catalog; error?: string; loading: boolean }
type CatalogContext = Snapshot & {
  refresh: () => void
  remember: (accountKey: string, model: string) => void
}

const CodingCodex = createContext<CatalogContext | null>(null)

export function CodingCodexProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<Snapshot>({ loading: true })
  const generation = useRef(0)

  const reload = useCallback(async (refresh: boolean, update?: CodexCatalogResult) => {
    const current = ++generation.current
    function fail(message: string) {
      if (generation.current === current) setSnapshot({ error: message, loading: false })
    }
    if (update && update.status !== 'success') return fail(errors[update.status])
    setSnapshot({ loading: true })
    try {
      const preference = await window.codexModelPreference.read()
      if (generation.current !== current) return
      if ('error' in preference) return fail(errors.unauthorized)
      const { accountKey, model } = preference
      let rows = preference.models
      if (update && !rows) return fail(errors.invalid)
      if (refresh || !rows) {
        const result = await window.listCodexModels(refresh)
        if (generation.current !== current) return
        if (result.status !== 'success') return fail(errors[result.status])
        rows = result.models
      }
      const models = rows.map(({ model, displayName }) => codingModel(model, displayName))
      setSnapshot({ catalog: { models, preference: { accountKey, model } }, loading: false })
    } catch {
      fail(errors.failed)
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

  function remember(accountKey: string, model: string) {
    setSnapshot(current => {
      const catalog = current.catalog
      if (catalog?.preference.accountKey !== accountKey || !catalog.models.some(item => item.slug === model)) {
        return current
      }
      return { ...current, catalog: { ...catalog, preference: { accountKey, model } } }
    })
  }

  return <CodingCodex.Provider value={{ ...snapshot, remember, refresh: () => reload(true) }}>
    {children}
  </CodingCodex.Provider>
}

export function useOrderedApiModels(slugs?: string[]) {
  const models = useContext(CodingCodex)?.catalog?.models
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
