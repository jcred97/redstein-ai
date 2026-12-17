export type ModelList = { models: string[]; reasoning_efforts: Record<string, string[]> }
export type ChatGPTModel = {
  slug: string
  displayName: string
  reasoningEfforts?: string[]
  defaultReasoningEffort?: string
}

export type ChatGPTModelPreference = {
  accountKey: string
  model: string | null
  efforts?: Record<string, string>
}

export interface ModelBridge {
  chatGPTModelPreference: {
    read(): Promise<ChatGPTModelPreference | { error: string }>
    save(accountKey: string, model: string, effort?: string): Promise<{ ok: true } | { error: string }>
  }
  listChatGPTModels(refresh?: boolean): Promise<{ models: ChatGPTModel[] } | { error: string }>
  listOpenAIModels(refresh?: boolean): Promise<ModelList | { error: string }>
  onOpenAIModelsChanged(callback: () => void): () => void
}
