import { useEffect, useState } from 'react'
import type { OllamaModel } from '../../bridge/models'

export function useOllamaModels(active: boolean) {
  const [result, setResult] = useState<{ models: OllamaModel[] } | { error: string }>()
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    if (!active) {
      setResult(undefined)
      return
    }
    let cancelled = false
    async function checkModels() {
      try {
        const response = await window.listOllamaModels()
        if (!cancelled) setResult(response)
      } catch {
        if (!cancelled) setResult({ error: 'Could not check Ollama. Try again.' })
      }
    }
    void checkModels()
    return () => { cancelled = true }
  }, [active, revision])

  return {
    models: result && 'models' in result ? result.models : undefined,
    error: result && 'error' in result ? result.error : undefined,
    loading: active && !result,
    refresh() {
      setResult(undefined)
      setRevision(value => value + 1)
    },
  }
}
