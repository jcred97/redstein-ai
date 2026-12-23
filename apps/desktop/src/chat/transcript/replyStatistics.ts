import type { ReplyStatistics } from '../../bridge/chat'

function tokensPerSecond(statistics: ReplyStatistics, count: number) {
  if ('requestedSpeed' in statistics) {
    const { totalMs } = statistics
    if (Number.isFinite(totalMs) && totalMs > 0) return count * 1000 / totalMs
  } else {
    const { generationNs } = statistics
    if (generationNs !== undefined && Number.isSafeInteger(generationNs) && generationNs > 0) {
      return count * 1_000_000_000 / generationNs
    }
  }
}

export function formatReplyStatistics(statistics: ReplyStatistics) {
  const { outputTokens } = statistics
  if (outputTokens === undefined || !Number.isSafeInteger(outputTokens) || outputTokens < 0) return ''

  const count = `${outputTokens} token${outputTokens === 1 ? '' : 's'}`
  const rate = tokensPerSecond(statistics, outputTokens)
  if (rate === undefined || !Number.isFinite(rate) || rate <= 0) return count

  const prefix = 'requestedSpeed' in statistics ? '≈' : ''
  return `${prefix}${rate < 1 ? '<1' : Math.round(rate)} tok/s · ${count}`
}
