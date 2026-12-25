import { expect, test } from 'vitest'
import type { Exchange } from '../src/bridge/chat'
import { localImageSubject, wantsImage } from '../src/chat/session/imageIntent'

const local = { connection: 'llama-cpp', model: 'model' } as const
const previous: Exchange = {
  ...local, id: 'first', question: 'Could you draw me a red fox, please?', reply: 'What style?',
}

test.each(['An image', ' a  picture, please! ', 'As an image.', 'A photo instead', 'An image of it', 'A picture of it'])(
  'a short clarification reuses only the requested subject: %s', clarification => {
    expect(localImageSubject(clarification, previous, local)).toBe('a red fox')
  })

test('a reference needs a previous subject and cannot replace a newly named subject', () => {
  expect(wantsImage('An image of it')).toBe(false)
  expect(localImageSubject('An image of it', undefined, local)).toBeUndefined()
  expect(localImageSubject('A picture of a lighthouse', previous, local)).toBeUndefined()
  expect(localImageSubject('An image of it in ASCII', previous, local)).toBeUndefined()
})

test('a clarification needs a completed text reply in the same local chat and model', () => {
  expect(wantsImage('An image')).toBe(false)
  expect(localImageSubject('An image', undefined, local)).toBeUndefined()
  expect(localImageSubject('An image', previous, undefined)).toBeUndefined()
  for (const change of [
    { reply: '' }, { replyImage: true }, { model: 'another' }, { connection: 'openai-api' },
    { activity: [{ stage: 'stopped', at: 1 }] }, { activity: [{ stage: 'writing', at: 1 }] },
  ] satisfies Partial<Exchange>[]) {
    expect(localImageSubject('An image', { ...previous, ...change }, local)).toBeUndefined()
  }
})

test.each([
  'Generate an ASCII smiley', 'Make a smiley emoji', 'Create an image prompt', 'Draw a cat in SVG',
  'What is a smiley?', 'Write a poem', 'Generate a description of a smiley',
])('a follow-up does not reuse an unrelated or text-only request: %s', question => {
  expect(localImageSubject('An image', { ...previous, question }, local)).toBeUndefined()
})
