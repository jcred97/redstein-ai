export type ModelList = { models: string[]; reasoning_efforts: Record<string, string[]> }
export type ChatGPTModel = { slug: string; displayName: string }

export interface ModelBridge {
  chatGPTModelPreference: {
    read(): Promise<{ accountKey: string; model: string | null } | { error: string }>
    save(accountKey: string, model: string): Promise<{ ok: true } | { error: string }>
  }
  listChatGPTModels(refresh?: boolean): Promise<{ models: ChatGPTModel[] } | { error: string }>
  listOpenAIModels(refresh?: boolean): Promise<ModelList | { error: string }>
  onOpenAIModelsChanged(callback: () => void): () => void
}
