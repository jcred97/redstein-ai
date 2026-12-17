import type { ModelBridge } from './models'
import type { ProviderBridge } from './providers'

declare global {
  interface Window extends ModelBridge, ProviderBridge {}
}
