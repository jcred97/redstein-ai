import { createContext, useContext, type ReactNode } from 'react'
import { useApiCatalog } from './useChatModel'

const CodingApiContext = createContext<ReturnType<typeof useApiCatalog> | null>(null)

export function CodingApiProvider({ children }: { children: ReactNode }) {
  const catalog = useApiCatalog()
  return <CodingApiContext.Provider value={catalog}>{children}</CodingApiContext.Provider>
}

export function useCodingApiModels() {
  const catalog = useContext(CodingApiContext)
  if (!catalog) throw new Error('The Coding API catalog requires CodingApiProvider.')
  return catalog
}
