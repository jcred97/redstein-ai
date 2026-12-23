import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { ReplyStatistics } from '../src/bridge/chat'
import { ChatTranscript } from '../src/chat/transcript/ChatTranscript'
import { formatReplyStatistics } from '../src/chat/transcript/replyStatistics'

const statistics: ReplyStatistics = {
  outputTokens: 120, firstTokenMs: 2000, totalMs: 5000, requestedSpeed: 'fast', reportedSpeed: 'standard',
}

test('only completed replies with measurements show a summary outside the answer text', () => {
  const exchanges = [
    { id: 'old', question: 'Old', reply: 'Saved' },
    { id: 'done', question: 'First', reply: 'Answer', statistics },
    { id: 'pending', question: 'Second', reply: 'Partial', statistics },
    { id: 'empty', question: 'Third', reply: '', statistics },
  ]
  render(<ChatTranscript chatId="chat" exchanges={exchanges} pending="pending" onOpenSource={vi.fn()} />)
  const summary = screen.getByRole('group', { name: 'Reply statistics' })
  expect(summary).toHaveTextContent('≈24 tokens/s · 120 output tokens · 2.0 s to first token · 5.0 s total · Fast requested · Standard used')
  expect(summary.previousElementSibling).toHaveTextContent(/^Answer$/)
})

test('llama.cpp uses generation nanoseconds independently of elapsed time and omits cloud tiers', () => {
  expect(formatReplyStatistics({ outputTokens: 120, generationNs: 2_500_000_000, firstTokenMs: 2000, totalMs: 5000 }))
    .toBe('48 tokens/s · 120 output tokens · 2.0 s to first token · 5.0 s total')
})

test.each([undefined, 0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
  'llama.cpp omits the rate for unreliable generation duration %s', generationNs => {
    expect(formatReplyStatistics({ outputTokens: 12, generationNs, totalMs: 3000 }))
      .toBe('12 output tokens · 3.0 s total')
  },
)

test('llama.cpp reports available timings without inventing token counts', () => {
  expect(formatReplyStatistics({ generationNs: 500_000_000, totalMs: 1000 })).toBe('1.0 s total')
  expect(formatReplyStatistics({ outputTokens: 0, generationNs: 500_000_000, totalMs: 1000 }))
    .toBe('0 output tokens · 1.0 s total')
})

test('missing usage and tier do not imply a rate or an applied speed', () => {
  expect(formatReplyStatistics({ totalMs: 50, requestedSpeed: 'normal' }))
    .toBe('<0.1 s total · Normal requested · Unreported')
})

test('zero elapsed time keeps the count and omits the rate and inconsistent first token time', () => {
  expect(formatReplyStatistics({ ...statistics, totalMs: 0, outputTokens: 1 }))
    .toBe('1 output token · 0.0 s total · Fast requested · Standard used')
})

test('invalid measurements are left out', () => {
  expect(formatReplyStatistics({ ...statistics, outputTokens: -1, firstTokenMs: NaN, totalMs: Infinity }))
    .toBe('Fast requested · Standard used')
})
