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
  | { status: 'success'; models: { id: string; model: string; displayName: string }[] }
  | { status: Exclude<CodexPlanResult['status'], 'success'> }

export type CodexTurnResult =
  | { status: 'success'; text: string }
  | { status: Exclude<CodexPlanResult['status'], 'success'> | 'blocked' | 'project-required' | 'context-limit' | 'conflict' | 'interrupted' }

export interface ProviderBridge {
  sendCodexMessage(requestId: string, input: {
    workspace?: 'coding'; projectId?: string
    chatId: string; accountKey: string; model: string; prompt: string; previousTurnId?: string
  }): Promise<CodexTurnResult>
  detectCodexCli(): Promise<CodexCliStatus>
  testCodexConnection(): Promise<CodexConnectionResult>
  testCodexPlan(): Promise<CodexPlanResult>
  listCodexModels(): Promise<CodexCatalogResult>
  openChatGPTUsage(): Promise<boolean>
  chatGPTSignIn: {
    account(): Promise<SavedAccount>
    start(): Promise<SignInResult>
    cancel(): Promise<void>
    disconnect(): Promise<{ status: 'disconnected' | 'storage-error' | 'error' }>
  }
  openAISettings: {
    status(): Promise<ProviderResult>
    testAndSave(key: string): Promise<ProviderResult>
    disconnect(): Promise<ProviderResult>
  }
}
