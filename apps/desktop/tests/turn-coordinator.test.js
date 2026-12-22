import { expect, test, vi } from 'vitest'
import { createTurnCoordinator } from '../electron/agent-harness/turn-coordinator.cjs'

test('each request owns one chat and sends only scoped reply updates', () => {
  const turns = createTurnCoordinator()
  const deliver = vi.fn()
  const first = turns.begin('a', 'one', deliver)
  expect(turns.begin('a', 'two', deliver)).toHaveProperty('error')
  expect(turns.begin('b', 'one', deliver)).toHaveProperty('error')
  const second = turns.begin('b', 'two', deliver)
  first.update({ status: 'reading', path: 'private' })
  second.update({ delta: 'hello', arguments: { source: 1 } })
  first.update({ status: 'private' })
  first.finish()
  first.update({ delta: 'stale' })
  expect(deliver.mock.calls).toEqual([['a', { status: 'reading' }], ['b', { delta: 'hello' }]])
  expect(second.current()).toBe(true)
})

test('late cleanup and deltas cannot affect a replacement using the same request ID', async () => {
  const turns = createTurnCoordinator()
  const deliver = vi.fn()
  const old = turns.begin('a', 'one', deliver)
  await turns.stop('a')
  expect(old.signal.aborted).toBe(true)
  const next = turns.begin('a', 'one', deliver)
  old.finish()
  old.update({ delta: 'late' })
  expect(next.current()).toBe(true)
  expect(deliver).not.toHaveBeenCalled()
})

test('Stop suppresses activity immediately but waits for tracked cleanup before reuse', async () => {
  const turns = createTurnCoordinator()
  const deliver = vi.fn()
  const turn = turns.begin('a', 'one', deliver)
  const cleanup = Promise.withResolvers()
  const running = turn.trackCleanup(cleanup.promise).finally(turn.finish)
  const done = vi.fn()
  const stopping = turns.stop('a').then(done)
  await Promise.resolve()
  turn.update({ status: 'finishing' })
  expect(turn.signal.aborted).toBe(true)
  expect(turns.begin('b', 'one', deliver)).toHaveProperty('error')
  expect(done).not.toHaveBeenCalled()
  expect(deliver).not.toHaveBeenCalled()
  cleanup.resolve()
  await Promise.all([running, stopping])
  expect(turns.busy('one')).toBe(false)
})

test('renderer teardown cancels all chats and invalidates their callbacks', () => {
  const turns = createTurnCoordinator()
  const deliver = vi.fn()
  const active = [turns.begin('a', 'one', deliver), turns.begin('b', 'two', deliver)]
  turns.stopAll()
  for (const turn of active) {
    expect(turn.signal.aborted).toBe(true)
    turn.update({ delta: 'late' })
  }
  expect(deliver).not.toHaveBeenCalled()
  expect(turns.begin('b', 'two', deliver).current()).toBe(true)
})
