export type ModelList = { models: string[]; reasoning_efforts: Record<string, string[]> }
export type ChatGPTModel = { slug: string; displayName: string }

export interface ModelBridge {
  listChatGPTModels(refresh?: boolean): Promise<{ models: ChatGPTModel[] } | { error: string }>
  listOpenAIModels(refresh?: boolean): Promise<ModelList | { error: string }>
  onOpenAIModelsChanged(callback: () => void): () => void
}
