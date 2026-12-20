import type { ReplyStatistics } from '../../bridge/chat'

const speeds = { normal: 'Normal', standard: 'Standard', fast: 'Fast', ultrafast: 'Ultrafast' }

function seconds(ms: number) {
  return ms > 0 && ms < 100 ? '<0.1 s' : `${(ms / 1000).toFixed(1)} s`
}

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
  const { outputTokens, firstTokenMs, totalMs } = statistics
  const parts: string[] = []
  const validTotal = Number.isFinite(totalMs) && totalMs >= 0
  if (outputTokens !== undefined && Number.isSafeInteger(outputTokens) && outputTokens >= 0) {
    const rate = tokensPerSecond(statistics, outputTokens)
    if (rate !== undefined && Number.isFinite(rate) && rate > 0) {
      const prefix = 'requestedSpeed' in statistics ? '≈' : ''
      parts.push(rate < 1 ? '<1 token/s' : `${prefix}${Math.round(rate)} tokens/s`)
    }
    parts.push(`${outputTokens} output token${outputTokens === 1 ? '' : 's'}`)
  }
  if (firstTokenMs !== undefined && Number.isFinite(firstTokenMs) && firstTokenMs >= 0 &&
      (!validTotal || firstTokenMs <= totalMs)) {
    parts.push(`${seconds(firstTokenMs)} to first token`)
  }
  if (validTotal) parts.push(`${seconds(totalMs)} total`)
  if ('requestedSpeed' in statistics) {
    const { requestedSpeed, reportedSpeed } = statistics
    parts.push(`${speeds[requestedSpeed]} requested`, reportedSpeed ? `${speeds[reportedSpeed]} used` : 'Unreported')
  }
  return parts.join(' · ')
}
