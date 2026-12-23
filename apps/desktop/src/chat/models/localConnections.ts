import type { LlamaConnection, LocalConnection } from '../../bridge/chat'

export type LocalChoice = {
  connection: LocalConnection; model: string; effort?: undefined; accountKey?: undefined
  displayName?: string; notice?: string
}

export function isLlama(connection?: string | null): connection is LlamaConnection {
  return connection === 'llama-cpp' || connection === 'llama-cpp-uncensored'
}

export function isLocal(connection?: string | null): connection is LocalConnection {
  return connection === 'ollama' || connection === 'ollama-uncensored' || isLlama(connection)
}

export function isUncensored(connection?: string) {
  return connection === 'ollama-uncensored' || connection === 'llama-cpp-uncensored'
}
