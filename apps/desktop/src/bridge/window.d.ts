import type { ChatBridge } from './chat'
import type { ModelBridge } from './models'
import type { ProviderBridge } from './providers'
import type { ReceiptBridge } from './receipts'

declare global {
  interface Window extends ChatBridge, ModelBridge, ProviderBridge, ReceiptBridge {}
}
