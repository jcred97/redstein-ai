import { expect, test, vi } from 'vitest'
import { interpretImagePrompt } from '../electron/local-models/image-prompt.cjs'

function request() {
  const controller = new AbortController()
  const model = 'local-model'
  const runtime = {
    status: vi.fn(() => ({ phase: 'ready', id: model })),
    chat: vi.fn(),
  }
  return {
    runtime, model, controller, signal: controller.signal,
    connection: 'llama-cpp', subject: 'two green boats',
  }
}

test.each(['llama-cpp', 'llama-cpp-uncensored'])('interprets only the current subject with %s', async connection => {
  const input = request()
  const subject = 'a sign reading "OPEN"\non a brick wall'
  const reply = 'An OPEN sign on a textured brick wall'
  input.runtime.chat.mockResolvedValue({ reply: '  ' + reply + '\n' })
  expect(await interpretImagePrompt({ ...input, connection, subject })).toBe(reply)
  expect(input.runtime.chat).toHaveBeenCalledOnce()
  const [turn] = input.runtime.chat.mock.calls[0]
  expect(turn).toMatchObject({ connection, model: input.model, history: [], onDelta: expect.any(Function) })
  expect(turn.signal.aborted).toBe(false)
  expect(JSON.parse(turn.prompt.split('\n').at(-1))).toEqual({ subject })
})

test.each([
  ['a paper boat', 'A macro close-up of folded paper'],
  ['a close-up of an old lock', 'A brass lock'],
  ['two shapes on the left', 'Two shapes on a plain background'],
])('keeps the original request when interpretation changes framing for %s', async (subject, reply) => {
  const input = request()
  input.runtime.chat.mockResolvedValue({ reply })
  expect(await interpretImagePrompt({ ...input, subject })).toBe(subject)
})

test('does not load or switch models, use busy models, or interpret cloud requests', async () => {
  const input = request()
  for (const change of [
    { runtime: undefined }, { model: 'other' }, { connection: 'openai-api' }, { connection: 'chatgpt' },
  ]) {
    expect(await interpretImagePrompt({ ...input, ...change })).toBe(input.subject)
  }
  for (const phase of ['idle', 'loading', 'ready']) {
    input.runtime.status.mockReturnValue({ phase, id: input.model, busy: phase === 'ready' })
    expect(await interpretImagePrompt(input)).toBe(input.subject)
  }
  expect(input.runtime.chat).not.toHaveBeenCalled()
})

test('keeps the original subject on errors and malformed output', async () => {
  const input = request()
  for (const reply of [null, '  ', 'first\nsecond', 'x'.repeat(501), '{"prompt":"test"}', 'I cannot help.']) {
    input.runtime.chat.mockResolvedValueOnce({ reply })
    expect(await interpretImagePrompt(input)).toBe(input.subject)
  }
  input.runtime.chat.mockResolvedValueOnce({ error: 'unavailable' })
  expect(await interpretImagePrompt(input)).toBe(input.subject)
  input.runtime.chat.mockRejectedValueOnce(new Error('unavailable'))
  expect(await interpretImagePrompt(input)).toBe(input.subject)
})

test('an internal timeout falls back to the subject without cancelling the image request', async () => {
  const input = request()
  const deadline = new AbortController()
  const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal)
  try {
    input.runtime.chat.mockImplementation(async ({ signal }) => {
      deadline.abort()
      return { reply: signal.aborted ? 'Late reply' : 'Active reply' }
    })
    expect(await interpretImagePrompt(input)).toBe(input.subject)
    expect(timeout).toHaveBeenCalledWith(15000)
    expect(input.runtime.chat.mock.calls[0][0].signal.aborted).toBe(true)
    expect(input.signal.aborted).toBe(false)
  } finally {
    timeout.mockRestore()
  }
})

test('Stop prevents generation even when the local model returns a completed reply', async () => {
  const input = request()
  input.runtime.chat.mockImplementation(async () => {
    input.controller.abort()
    return { reply: 'Two small green boats' }
  })
  await expect(interpretImagePrompt(input)).rejects.toMatchObject({ name: 'AbortError' })
  await expect(interpretImagePrompt(input)).rejects.toMatchObject({ name: 'AbortError' })
  expect(input.runtime.chat).toHaveBeenCalledOnce()
})
