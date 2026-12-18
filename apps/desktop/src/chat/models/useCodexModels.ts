import { useEffect, useState } from 'react'
import type { ChatGPTModel } from '../../bridge/models'
import type { CodexCatalogResult } from '../../bridge/providers'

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

export function useCodexModels(active: boolean) {
  const [catalog, setCatalog] = useState<Catalog>()
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    setCatalog(undefined)
    setError('')
    if (!active) return
    let cancelled = false
    async function load() {
      try {
        const preference = await window.codexModelPreference.read()
        if (cancelled) return
        if ('error' in preference) return setError(errors.unauthorized)
        const result = await window.listCodexModels()
        if (cancelled) return
        if (result.status !== 'success') return setError(errors[result.status])
        const models = result.models.map(({ model, displayName }) => ({ slug: model, displayName }))
        setCatalog({ models, preference })
      } catch {
        if (!cancelled) setError(errors.failed)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [active, revision])

  return {
    models: catalog?.models,
    preference: catalog?.preference,
    error,
    loading: active && !catalog && !error,
    refresh: () => setRevision(value => value + 1),
  }
}
