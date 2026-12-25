import type { ChatBridge } from './chat'
import type { LocalModelLibrary } from './localModels'
import type { ModelBridge } from './models'
import type { CodingRepositoryBridge } from './projects'
import type { ProviderBridge } from './providers'
import type { ReceiptBridge } from './receipts'

type ImageStorageMode = 'database' | 'both' | 'folder'
type ImageFolder = { mode: ImageStorageMode; folder: string; custom: boolean; canReset?: boolean; error?: string }

declare global {
  interface Window extends ChatBridge, ModelBridge, ProviderBridge, ReceiptBridge, CodingRepositoryBridge {
    localImages?: {
      getOutputFolder(): Promise<ImageFolder>
      setStorageMode(mode: ImageStorageMode): Promise<ImageFolder>
      chooseOutputFolder(): Promise<ImageFolder>
      resetOutputFolder(): Promise<ImageFolder>
      listCheckpoints(): Promise<{ checkpoints: string[] } | { error: string }>
      read(chatId: string, turnId: string): Promise<{ image: string } | { error: string }>
    }
    localModelLibrary?: LocalModelLibrary
  }
}
