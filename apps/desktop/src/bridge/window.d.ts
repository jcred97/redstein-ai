import type { ModelBridge } from './models'

declare global {
  interface Window extends ModelBridge {}
}
