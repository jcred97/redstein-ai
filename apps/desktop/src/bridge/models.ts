export type ModelList = { models: string[]; reasoning_efforts: Record<string, string[]> }

export interface ModelBridge {
  listOpenAIModels(refresh?: boolean): Promise<ModelList | { error: string }>
  onOpenAIModelsChanged(callback: () => void): () => void
}
