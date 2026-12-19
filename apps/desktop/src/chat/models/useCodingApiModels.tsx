import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { useApiCatalog } from './useChatModel'

const CodingApiContext = createContext<ReturnType<typeof useApiCatalog> | null>(null)

export function CodingApiProvider({ children }: { children: ReactNode }) {
  const catalog = useApiCatalog(true)
  const { loadModels } = catalog
  const [checking, setChecking] = useState(true)
  const [notice, setNotice] = useState('')
  const generation = useRef(0)

  const check = useCallback(async (refresh = false) => {
    const request = ++generation.current
    setChecking(true)
    setNotice('')
    try {
      const status = await window.openAISettings.status()
      if (request !== generation.current) return
      if ('error' in status) setNotice(status.error)
      else if (!status.suffix) setNotice('Connect your OpenAI API key in Settings → AI connections.')
      else await loadModels(refresh)
    } catch {
      if (request === generation.current) setNotice('Could not check the OpenAI API connection. Try again.')
    } finally {
      if (request === generation.current) setChecking(false)
    }
  }, [loadModels])

  useEffect(() => {
    void check()
    const unsubscribe = window.onOpenAIModelsChanged?.(() => { void check() })
    return () => {
      generation.current++
      unsubscribe?.()
    }
  }, [check])

  return <CodingApiContext.Provider value={{
    ...catalog, loading: checking || catalog.loading, error: notice || catalog.error, loadModels: check,
  }}>{children}</CodingApiContext.Provider>
}

export function useCodingApiModels() {
  const catalog = useContext(CodingApiContext)
  if (!catalog) throw new Error('The Coding API catalog requires CodingApiProvider.')
  return catalog
}
