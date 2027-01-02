export type LocalModelCategory = 'standard' | 'uncensored'

export type ProjectorStatus = {
  bytes: number
  filename: string
  state: 'missing' | 'verified' | 'invalid'
}

export type ChatModelChoice = {
  id: string
  category: LocalModelCategory
  label: string
  name: string
  isDefault: boolean
}

export type ChatManagerStatus = {
  directory: string
  choices: ChatModelChoice[]
  registered: Record<string, boolean>
  installed: Record<string, boolean>
  downloadBytes: Record<string, number>
  projectors: Partial<Record<string, ProjectorStatus>>
  active?: {
    target: string | string[]
    projector?: 'verify'
    phase: string
    received: number
    total: number
  }
  error?: string
}

export interface ChatModelManagerBridge {
  managerStatus(): Promise<ChatManagerStatus>
  install(target: string | string[]): Promise<ChatManagerStatus>
  verifyProjector(id: string): Promise<ChatManagerStatus>
  cancelInstall(): Promise<void>
}

export type LocalModel = {
  id: string
  name: string
  displayName?: string
  visionSupported?: true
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
  split?: { gpuLayers: number; totalLayers: number }
  contextSize?: number
  vision?: boolean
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
  load(id: string, backend: LocalBackend | 'auto', vision?: true, requestId?: string): Promise<RuntimeStatus>
  switchModel?(expectedId: string, id: string, backend: LocalBackend | 'auto', vision?: true, requestId?: string): Promise<RuntimeStatus>
  cancelLoad?(id: string, requestId?: string): Promise<RuntimeStatus>
  unload(): Promise<RuntimeStatus>
  add(category: LocalModelCategory): Promise<LibraryResult>
  update(id: string, name: string, category: LocalModelCategory): Promise<LibraryResult>
  relink(id: string): Promise<LibraryResult>
  remove(id: string): Promise<LibraryResult>
}
