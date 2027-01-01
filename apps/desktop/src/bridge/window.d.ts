import type { ChatBridge } from './chat'
import type { ChatModelManagerBridge, LocalModelLibrary } from './localModels'
import type { ModelBridge } from './models'
import type { ProfileBridge } from './profile'
import type { CodingRepositoryBridge } from './projects'
import type { ProviderBridge } from './providers'
import type { ReceiptBridge } from './receipts'

type ImageStorageMode = 'database' | 'both' | 'folder'
export type ImagePackage = 'comfy' | 'sdxl' | 'sd15'
export type ImageManagerStatus = {
  directory: string
  installed: Record<ImagePackage, boolean>
  downloadBytes: Record<ImagePackage, number>
  active?: { target: ImagePackage | 'all'; phase: string; received: number; total: number }
  error?: string
  external?: boolean
  restartRequired?: boolean
}
type ImageFolder = { mode: ImageStorageMode; folder: string; custom: boolean; canReset?: boolean; error?: string }

declare global {
  interface Window extends ChatBridge, ModelBridge, ProviderBridge, ReceiptBridge, CodingRepositoryBridge {
    localImages?: {
      managerStatus(): Promise<ImageManagerStatus>
      install(target: ImagePackage | 'all'): Promise<ImageManagerStatus>
      cancelInstall(): Promise<void>
      getOutputFolder(): Promise<ImageFolder>
      setStorageMode(mode: ImageStorageMode): Promise<ImageFolder>
      chooseOutputFolder(): Promise<ImageFolder>
      resetOutputFolder(): Promise<ImageFolder>
      listCheckpoints(): Promise<{ checkpoints: string[] } | { error: string }>
      read(chatId: string, turnId: string): Promise<{ image: string } | { error: string }>
    }
    chatModelManager?: ChatModelManagerBridge
    localModelLibrary?: LocalModelLibrary
    localProfile: ProfileBridge
  }
}
