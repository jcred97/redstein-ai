export type LocalModelCategory = 'standard' | 'uncensored'

export type ProjectorStatus = {
  bytes: number
  filename: string
  state: 'missing' | 'verified' | 'invalid'
}

export type ChatManagerStatus = {
  directory: string
  installed: Record<LocalModelCategory, boolean>
  downloadBytes: Record<LocalModelCategory, number>
  projectors?: Record<LocalModelCategory, ProjectorStatus>
  active?: {
    target: LocalModelCategory | 'all'
    projector?: 'install' | 'verify'
    phase: string
    received: number
    total: number
  }
  error?: string
}

export interface ChatModelManagerBridge {
  managerStatus(includeProjectors?: boolean): Promise<ChatManagerStatus>
  install(target: LocalModelCategory | 'all'): Promise<ChatManagerStatus>
  installProjector(category: LocalModelCategory): Promise<ChatManagerStatus>
  verifyProjector(category: LocalModelCategory): Promise<ChatManagerStatus>
  cancelInstall(): Promise<void>
}

export type LocalModel = {
  id: string
  name: string
  fileName: string
  redsteinStandard?: true
  redsteinUncensored?: true
  size: number
  architecture: string
  quantization?: string
  hasChatTemplate: boolean
  category: LocalModelCategory
  status: 'available' | 'missing' | 'changed'
}

export type LibraryResult = { models: LocalModel[] } | { error: string } | { cancelled: true }

export type LocalBackend = 'cpu' | 'cuda'
export type RuntimeStatus = {
  phase: 'idle' | 'loading' | 'ready' | 'unloading'
  id?: string
  backend?: LocalBackend
  contextSize?: number
  busy?: boolean
  idleMinutes?: number
  idleDeadline?: number
  error?: string
  memory?: { freeRam: number; requiredRam: number; freeVram?: number; requiredVram?: number }
}

export interface LocalModelLibrary {
  list(): Promise<LibraryResult>
  runtimeStatus(): Promise<RuntimeStatus>
  setIdleMinutes(minutes: number): Promise<RuntimeStatus>
  load(id: string, backend: LocalBackend | 'auto'): Promise<RuntimeStatus>
  switchModel?(expectedId: string, id: string, backend: LocalBackend | 'auto'): Promise<RuntimeStatus>
  cancelLoad?(id: string): Promise<RuntimeStatus>
  unload(): Promise<RuntimeStatus>
  add(category: LocalModelCategory): Promise<LibraryResult>
  update(id: string, name: string, category: LocalModelCategory): Promise<LibraryResult>
  relink(id: string): Promise<LibraryResult>
  remove(id: string): Promise<LibraryResult>
}
