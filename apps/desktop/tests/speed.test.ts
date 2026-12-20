import { act, renderHook } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { useSpeed } from '../src/chat/models/useSpeed'

test('a saved speed applies to new drafts for the same connection, account and model only', () => {
  const draft = (connection = 'chatgpt', account = 'a', model = 'one') =>
    renderHook(() => useSpeed(connection, account, model, ['fast', 'ultrafast']))
  const first = draft()
  const second = draft()
  act(() => second.result.current.chooseSpeed('ultrafast'))
  first.rerender()
  expect(first.result.current.speed).toBe('normal')
  expect(draft().result.current.speed).toBe('ultrafast')
  expect(draft('codex').result.current.speed).toBe('normal')
  expect(draft('chatgpt', 'b').result.current.speed).toBe('normal')
  expect(draft('chatgpt', 'a', 'two').result.current.speed).toBe('normal')
})

test('API speeds reset on connection change and unavailable levels cannot be selected', () => {
  let changed!: () => void
  vi.stubGlobal('onOpenAIModelsChanged', (listener: () => void) => { changed = listener })
  const { result } = renderHook(() => useSpeed('openai-api', undefined, 'one', ['fast']))
  act(() => result.current.chooseSpeed('ultrafast'))
  expect(result.current.speed).toBe('normal')
  act(() => result.current.chooseSpeed('fast'))
  expect(result.current.speed).toBe('fast')
  act(() => changed())
  expect(result.current.speed).toBe('normal')
  expect(sessionStorage.length).toBe(0)
})
