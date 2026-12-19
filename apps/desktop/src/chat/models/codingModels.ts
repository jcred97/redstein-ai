import type { ChatGPTModel } from '../../bridge/models'
import { modelName } from '../../shared/modelName'

export function codingModel(slug: string, fallback?: string): ChatGPTModel {
  const name = modelName(slug)
  return { slug, displayName: name === slug && fallback ? fallback : name }
}

export function orderedApiModels(slugs: string[], codex: ChatGPTModel[] = []) {
  const remaining = new Set(slugs)
  const models: ChatGPTModel[] = []
  for (const { slug } of codex) {
    if (remaining.delete(slug)) models.push(codingModel(slug))
  }
  for (const slug of remaining) models.push(codingModel(slug))
  return models
}
