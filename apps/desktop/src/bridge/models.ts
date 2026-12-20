export type Speed = 'normal' | 'fast' | 'ultrafast'
export type ModelList = {
  models: string[]
  reasoning_efforts: Record<string, string[]>
  speed_tiers?: Record<string, Speed[]>
}
export type OllamaModel = {
  name: string
  size: number
  parameterSize?: string
  quantization?: string
  category: 'standard' | 'uncensored'
}

export type CodexModel = Omit<ChatGPTModel, 'slug'> & { id: string; model: string }

export type ChatGPTModel = {
  slug: string
  displayName: string
  reasoningEfforts?: string[]
  defaultReasoningEffort?: string
  speeds?: Speed[]
}

export type ChatGPTModelPreference = {
  accountKey: string
  model: string | null
  efforts?: Record<string, string>
}

export interface ModelBridge {
  codexModelPreference: {
    read(): Promise<(ChatGPTModelPreference & { models?: CodexModel[] }) | { error: string }>
    save(accountKey: string, model: string, effort?: string): Promise<{ ok: true } | { error: string }>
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
