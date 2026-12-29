import type { LlamaConnection, LocalConnection, OllamaConnection } from '../../bridge/chat'

export type LocalChoice = {
  connection: LlamaConnection; model: string; effort?: undefined; accountKey?: undefined
  displayName?: string; notice?: string; autoLoad?: boolean; checking?: boolean; visionSupported?: boolean
}

export function canSendLocal(choice: LocalChoice) {
  return !!choice.model && !choice.checking && !choice.notice
}

export function isLlama(connection?: string | null): connection is LlamaConnection {
  return connection === 'llama-cpp' || connection === 'llama-cpp-uncensored'
}

export function isOllama(connection?: string | null): connection is OllamaConnection {
  return connection === 'ollama' || connection === 'ollama-uncensored'
}

export function isLocal(connection?: string | null): connection is LocalConnection {
  return isOllama(connection) || isLlama(connection)
}

export function isUncensored(connection?: string) {
  return connection === 'ollama-uncensored' || connection === 'llama-cpp-uncensored'
}
