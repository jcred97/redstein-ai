import type { ReplyUsage } from './chat'
import type { RepositoryContext } from './projects'
import type { CodexModel, Speed } from './models'

export type ProviderResult = { suffix: string | null } | { error: string }
export type ChatGPTAccount = { email: string | null; name: string | null; planAccess: boolean }
export type SavedAccount = ChatGPTAccount | { status: 'storage-error' | 'expired' } | null
export type SignInFailure = 'cancelled' | 'invalid' | 'denied' | 'timeout' | 'error' | 'busy' | 'storage-error' | 'unavailable'
export type SignInResult = { status: 'signed-in'; account: ChatGPTAccount } | { status: SignInFailure }

export type CodexCliStatus =
  | { status: 'available'; version: string }
  | { status: 'missing' | 'timeout' | 'unreadable' | 'unavailable' }

export type CodexConnectionResult = {
  status: 'success' | 'missing' | 'timeout' | 'failed' | 'invalid' | 'busy'
}

export type CodexPlanResult = {
  status: CodexConnectionResult['status'] | 'unauthorized' | 'unverified'
}

export type CodexCatalogResult =
  | { status: 'success'; models: CodexModel[] }
  | { status: Exclude<CodexPlanResult['status'], 'success'> }

export type CodexTurnResult =
  | { status: 'context-error'; error: string }
  | ({ status: 'success'; text: string } & ReplyUsage)
  | { status: Exclude<CodexPlanResult['status'], 'success'> | 'blocked' | 'project-required' | 'context-limit' | 'conflict' | 'interrupted' | 'api-unavailable' | 'speed-unavailable' }

export interface ProviderBridge {
  sendCodexMessage(requestId: string, input: {
    chatId: string; model: string; prompt: string; previousTurnId?: string; effort?: string; speed?: Speed
  } & RepositoryContext & (
    { connection?: never; accountKey: string; workspace?: 'coding'; projectId?: string }
    | { connection: 'openai-api'; accountKey?: never; workspace: 'coding'; projectId: string }
  )): Promise<CodexTurnResult>
  detectCodexCli(): Promise<CodexCliStatus>
  testCodexConnection(): Promise<CodexConnectionResult>
  testCodexPlan(): Promise<CodexPlanResult>
  listCodexModels(refresh?: boolean): Promise<CodexCatalogResult>
  onCodexModelsChanged(callback: (result?: CodexCatalogResult) => void): () => void
  openChatGPTUsage(): Promise<boolean>
  chatGPTSignIn: {
    account(): Promise<SavedAccount>
    start(): Promise<SignInResult>
    cancel(): Promise<void>
    disconnect(): Promise<{ status: 'disconnected' | 'storage-error' | 'error' }>
  }
  onOpenAIKeyChanging(callback: (operation: 'disconnect' | 'replace') => void): () => void
  openAISettings: {
    status(): Promise<ProviderResult>
    testAndSave(key: string): Promise<ProviderResult>
    disconnect(): Promise<ProviderResult>
  }
}
