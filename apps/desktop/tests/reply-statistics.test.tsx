import { render, renderHook, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { ReplyStatistics } from '../src/bridge/chat'
import { useReplyStatistics } from '../src/chat/session/useReplyStatistics'
import { ChatTranscript } from '../src/chat/transcript/ChatTranscript'
import { formatReplyStatistics } from '../src/chat/transcript/replyStatistics'

const statistics: ReplyStatistics = {
  outputTokens: 120, firstTokenMs: 2000, totalMs: 5000, requestedSpeed: 'fast', reportedSpeed: 'standard',
}

test('only completed replies show plain token statistics inside the reply actions', () => {
  const exchanges = [
    { id: 'old', question: 'Old', reply: 'Saved' },
    { id: 'done', question: 'First', reply: 'Answer', statistics },
    { id: 'pending', question: 'Second', reply: 'Partial', statistics },
    { id: 'empty', question: 'Third', reply: '', statistics },
  ]
  render(<ChatTranscript chatId="chat" exchanges={exchanges} pending="pending" onOpenSource={vi.fn()} />)
  const summary = screen.getByRole('group', { name: 'Reply statistics' })
  const actions = screen.getByText('Answer').closest('article')!.nextElementSibling
  expect(actions).toHaveAccessibleName('Reply actions')
  expect(actions).toContainElement(summary)
  expect(summary).toHaveTextContent(/^≈24 tok\/s · 120 tokens$/)
  expect(within(summary).queryByRole('button')).toBeNull()
})

test('timings and speed tiers remain in memory only for the matching chat and turn', () => {
  const { result } = renderHook(useReplyStatistics)
  const turns = [{ id: 'first', question: 'Hello', reply: 'Hi' }, { id: 'second', question: 'Next', reply: 'OK' }]
  result.current.remember('chat', 'first', statistics)
  expect(result.current.restore('chat', turns)).toEqual([{ ...turns[0], statistics }, turns[1]])
  expect(result.current.restore('other', turns)).toEqual(turns)
  result.current.remove('chat')
  expect(result.current.restore('chat', turns)).toEqual(turns)
})

test('llama.cpp uses generation nanoseconds independently of elapsed time', () => {
  expect(formatReplyStatistics({ outputTokens: 120, generationNs: 2_500_000_000, firstTokenMs: 2000, totalMs: 5000 }))
    .toBe('48 tok/s · 120 tokens')
})

test('rates below one still distinguish estimated averages from local generation', () => {
  expect(formatReplyStatistics({ ...statistics, outputTokens: 1 })).toBe('≈<1 tok/s · 1 token')
  expect(formatReplyStatistics({ outputTokens: 1, generationNs: 2_000_000_000, totalMs: 3000 }))
    .toBe('<1 tok/s · 1 token')
})

test.each([undefined, 0, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
  'llama.cpp omits the rate for unreliable generation duration %s', generationNs => {
    expect(formatReplyStatistics({ outputTokens: 12, generationNs, totalMs: 3000 })).toBe('12 tokens')
  },
)

test('a missing output count leaves reply actions available without a statistics label', () => {
  const exchanges = [{ id: 'done', question: 'First', reply: 'Answer', statistics: { totalMs: 1000 } }]
  render(<ChatTranscript chatId="chat" exchanges={exchanges} onOpenSource={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'Copy reply' })).toBeEnabled()
  expect(screen.queryByRole('group', { name: 'Reply statistics' })).toBeNull()
})

test('zero counts and zero elapsed time show the count alone', () => {
  expect(formatReplyStatistics({ outputTokens: 0, generationNs: 500_000_000, totalMs: 1000 })).toBe('0 tokens')
  expect(formatReplyStatistics({ ...statistics, totalMs: 0, outputTokens: 1 })).toBe('1 token')
})

test.each([undefined, -1, 0.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])(
  'missing or invalid token count %s hides all statistics', outputTokens => {
    expect(formatReplyStatistics({ ...statistics, outputTokens })).toBe('')
  },
)
