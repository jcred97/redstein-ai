import { useState } from 'react'
import type { Exchange } from '../../bridge/chat'
import { isLlama } from '../models/localConnections'

type Preview = Pick<Exchange, 'localFiles' | 'localSheets' | 'attachmentOnly'>
const maxPreviewTurns = 8

export function useLocalPreviews() {
  const [cache] = useState(() => {
    const recent = new Map<string, { chatId: string; preview: Preview }>()
    return {
      remember(chatId: string, turn: Exchange) {
        if (!isLlama(turn.connection)) return
        const { id, localFiles, localSheets, attachmentOnly } = turn
        if (!localFiles?.length && !localSheets?.length) return
        recent.set(id, { chatId, preview: { localFiles, localSheets, attachmentOnly } })
        if (recent.size > maxPreviewTurns) recent.delete(recent.keys().next().value!)
      },
      restore(chatId: string, exchanges: Exchange[]) {
        return exchanges.map(turn => {
          const entry = recent.get(turn.id)
          return entry?.chatId === chatId && isLlama(turn.connection) ? { ...turn, ...entry.preview } : turn
        })
      },
      remove(chatId: string) {
        for (const [id, entry] of recent) if (entry.chatId === chatId) recent.delete(id)
      },
    }
  })
  return cache
}
