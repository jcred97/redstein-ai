export type LocalModelCategory = 'standard' | 'uncensored'

export type LocalModel = {
  id: string
  name: string
  fileName: string
  storage?: 'ollama'
  redsteinStandard?: true
  redsteinUncensored?: true
  size: number
  architecture: string
  quantization?: string
  hasChatTemplate: boolean
  category: LocalModelCategory
  status: 'available' | 'missing' | 'changed'
}

export type OllamaCandidate = Omit<LocalModel, 'fileName' | 'category' | 'status' | 'storage' | 'redsteinStandard' | 'redsteinUncensored'>
export type CopyProgress = { requestId: string; percent: number }
export type LibraryResult = { models: LocalModel[] } | { error: string } | { cancelled: true }
export type DiscoveryResult = { candidates: OllamaCandidate[] } | { error: string } | { cancelled: true }

export type LocalBackend = 'cpu' | 'cuda'
export type RuntimeStatus = {
  phase: 'idle' | 'loading' | 'ready' | 'unloading'
  id?: string
  backend?: LocalBackend
  error?: string
  memory?: { freeRam: number; requiredRam: number; freeVram?: number; requiredVram?: number }
}

export interface LocalModelLibrary {
  list(): Promise<LibraryResult>
  runtimeStatus(): Promise<RuntimeStatus>
  load(id: string, backend: LocalBackend): Promise<RuntimeStatus>
  unload(): Promise<RuntimeStatus>
  discoverOllama(): Promise<DiscoveryResult>
  addOllama(id: string, category: LocalModelCategory): Promise<LibraryResult>
  copyToRedstein(id: string, requestId: string): Promise<LibraryResult>
  cancelCopy(requestId: string): Promise<void>
  onCopyProgress(callback: (progress: CopyProgress) => void): () => void
  add(category: LocalModelCategory): Promise<LibraryResult>
  update(id: string, name: string, category: LocalModelCategory): Promise<LibraryResult>
  relink(id: string): Promise<LibraryResult>
  remove(id: string): Promise<LibraryResult>
}
