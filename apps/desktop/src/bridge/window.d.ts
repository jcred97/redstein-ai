import type { ChatBridge } from './chat'
import type { LocalModelLibrary } from './localModels'
import type { ModelBridge } from './models'
import type { CodingRepositoryBridge } from './projects'
import type { ProviderBridge } from './providers'
import type { ReceiptBridge } from './receipts'

declare global {
  interface Window extends ChatBridge, ModelBridge, ProviderBridge, ReceiptBridge, CodingRepositoryBridge {
    localModelLibrary?: LocalModelLibrary
  }
}
