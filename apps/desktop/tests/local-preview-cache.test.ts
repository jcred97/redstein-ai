import { renderHook } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Exchange } from '../src/bridge/chat'
import { useLocalPreviews } from '../src/chat/attachments/useLocalPreviews'

const turn: Exchange = { id: 'one', connection: 'llama-cpp', question: 'Attached files', reply: 'A chart.' }
const localFiles = [{ name: 'chart.png', mime: 'image/png', size: 5, image: new Blob(['chart']) }]

test('local previews only return to their original chat and turn until deleted', () => {
  const { result } = renderHook(useLocalPreviews)
  const cache = result.current
  cache.remember('chat', { ...turn, localFiles, attachmentOnly: true })
  expect(cache.restore('chat', [turn])[0]).toMatchObject({ localFiles, attachmentOnly: true })
  expect(cache.restore('other', [turn])).toEqual([turn])
  expect(cache.restore('chat', [{ ...turn, id: 'two' }])[0].localFiles).toBeUndefined()
  expect(cache.restore('chat', [{ ...turn, connection: 'chatgpt' }])[0].localFiles).toBeUndefined()
  cache.remove('chat')
  expect(cache.restore('chat', [turn])).toEqual([turn])
})

test('only the eight newest local attachment turns survive navigation', () => {
  const { result } = renderHook(useLocalPreviews)
  const cache = result.current
  const turns = Array.from({ length: 9 }, (_, index) => ({ ...turn, id: String(index) }))
  for (const item of turns) cache.remember('chat', { ...item, localFiles })
  const restored = cache.restore('chat', turns)
  expect(restored[0].localFiles).toBeUndefined()
  expect(restored.slice(1).every(item => item.localFiles === localFiles)).toBe(true)
})
