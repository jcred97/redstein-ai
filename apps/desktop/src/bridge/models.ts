export type ModelList = { models: string[]; reasoning_efforts: Record<string, string[]> }
export type OllamaModel = {
  name: string
  size: number
  parameterSize?: string
  quantization?: string
  category: 'standard' | 'uncensored'
}

export type CodexModel = { id: string; model: string; displayName: string }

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
  codexModelPreference: {
    read(): Promise<{ accountKey: string; model: string | null; models?: CodexModel[] } | { error: string }>
    save(accountKey: string, model: string): Promise<{ ok: true } | { error: string }>
  }
  listOllamaModels(): Promise<{ models: OllamaModel[] } | { error: string }>
  chatGPTModelPreference: {
    read(): Promise<ChatGPTModelPreference | { error: string }>
    save(accountKey: string, model: string, effort?: string): Promise<{ ok: true } | { error: string }>
  }
  listChatGPTModels(refresh?: boolean): Promise<{ models: ChatGPTModel[] } | { error: string }>
  listOpenAIModels(refresh?: boolean): Promise<ModelList | { error: string }>
  onOpenAIModelsChanged(callback: () => void): () => void
}
