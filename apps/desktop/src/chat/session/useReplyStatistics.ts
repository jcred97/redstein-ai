import { useState } from 'react'
import type { Exchange, ReplyStatistics } from '../../bridge/chat'

export function useReplyStatistics() {
  const [cache] = useState(() => {
    const chats = new Map<string, Map<string, ReplyStatistics>>()
    return {
      remember(chatId: string, turnId: string, statistics?: ReplyStatistics) {
        if (!statistics) return
        const turns = chats.get(chatId) ?? new Map<string, ReplyStatistics>()
        turns.set(turnId, statistics)
        chats.set(chatId, turns)
      },
      restore(chatId: string, exchanges: Exchange[]) {
        const turns = chats.get(chatId)
        if (!turns) return exchanges
        return exchanges.map(turn => {
          const statistics = turns.get(turn.id)
          return statistics ? { ...turn, statistics } : turn
        })
      },
      remove(chatId: string) {
        chats.delete(chatId)
      },
    }
  })
  return cache
}
