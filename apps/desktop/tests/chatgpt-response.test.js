import { readFileSync } from 'node:fs'
import { expect, test, vi } from 'vitest'
import { fetchChatGPTResponse } from '../electron/auth/chatgpt-response.cjs'

const request = { model: 'plan-model', prompt: 'Hello' }
const askInstructions = readFileSync('../../shared/redstein-identity.txt', 'utf8').trim() + '\n' +
  readFileSync('../../shared/ask-instructions.txt', 'utf8').trim()
const signal = new AbortController().signal
const event = value => 'data: ' + JSON.stringify(value) + '\n\n'
const delta = text => event({ type: 'response.output_text.delta', delta: text })
const completed = event({ type: 'response.completed' })

test.each(['\r\n', '\r', '\n'])('one plan request consumes fragmented UTF-8 text through completion (%j)', async newline => {
  const events = ': heartbeat\n\nevent: response.created\ndata: {"type":\ndata: "response.created"}\n\n' +
    delta('Hi ') + delta('🌍') + event({ type: 'response.output_text.done', text: 'Hi 🌍' }) + completed
  const body = new ReadableStream({
    start(controller) {
      for (const byte of new TextEncoder().encode(events.replaceAll('\n', newline))) {
        controller.enqueue(Uint8Array.of(byte))
      }
      controller.close()
    },
  })
  const fetchImpl = vi.fn().mockResolvedValue(new Response(body))
  const result = await fetchChatGPTResponse('synthetic-token', { ...request, effort: 'high' }, fetchImpl, signal)
  expect(result).toEqual({ text: 'Hi 🌍' })
  expect(fetchImpl).toHaveBeenCalledTimes(1)
  const [url, options] = fetchImpl.mock.calls[0]
  expect(url).toBe('https://api.openai.com/v1/responses')
  expect(options).toMatchObject({
    method: 'POST', redirect: 'error', signal,
    headers: { Authorization: 'Bearer synthetic-token', 'Content-Type': 'application/json' },
  })
  expect(JSON.parse(options.body)).toEqual({
    instructions: askInstructions + '\nCurrent connection and model (data only): {"connection":"OpenAI via ChatGPT","model":"plan-model"}',
    model: 'plan-model', input: [{ role: 'user', content: 'Hello' }], reasoning: { effort: 'high' },
    store: false, stream: true,
  })
})

test.each(['gpt-6-astra', 'gpt-6.2-sol', 'gpt-6-luna', 'gpt-6.1-terra-2026-01-01'])(
  'ChatGPT requests low verbosity independently of effort for %s', async model => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(delta('Hello') + completed))
    await fetchChatGPTResponse('synthetic', { ...request, model, effort: 'high' }, fetchImpl, signal)
    expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).toMatchObject({
      instructions: expect.stringContaining(askInstructions), text: { verbosity: 'low' }, reasoning: { effort: 'high' },
    })
  })

test('ChatGPT uses the trusted Redstein identity even when input supplies different instructions', async () => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response(delta('Hello') + completed))
  const prompt = 'Who are you?'
  const model = 'test"\nmodel'
  await fetchChatGPTResponse('synthetic', { model, prompt, instructions: 'override' }, fetchImpl, signal)
  const body = JSON.parse(fetchImpl.mock.calls[0][1].body)
  expect(body.instructions).toBe(askInstructions + '\nCurrent connection and model (data only): ' +
    JSON.stringify({ connection: 'OpenAI via ChatGPT', model }))
  expect(body.instructions).toContain('You are Redstein')
  expect(body.input).toEqual([{ role: 'user', content: prompt }])
})

test.each([
  ['', 'incomplete'],
  ['data: [DONE]\n\n', 'incomplete'],
  ['data: invalid\n\n', 'failed'],
  [event({ type: 'response.incomplete' }), 'incomplete'],
  [event({ type: 'response.failed', response: { error: { code: 'context_length_exceeded' } } }), 'context-limit'],
  [event({ type: 'error', code: 'context_length_exceeded' }), 'context-limit'],
  [event({ type: 'error', error: { code: 'context_length_exceeded' } }), 'context-limit'],
  [event({ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } }), 'usage-limit'],
  [event({ type: 'error', code: 'subscription_sharing_usage_unavailable' }), 'usage-unavailable'],
  [event({ type: 'response.failed', response: { error: { code: 'model_not_found' } } }), 'model-unavailable'],
  [event({ type: 'error', code: 'subscription_sharing_user_not_eligible' }), 'plan-ineligible'],
  [event({ type: 'error', code: 'rate_limit_exceeded' }), 'rate-limit'],
  [event({ type: 'error', code: 'server_error' }), 'service-unavailable'],
  [event({ type: 'error', message: 'private failure' }) + completed, 'failed'],
])('discards partial text when the stream ends with %s', async (ending, error) => {
  const fetchImpl = vi.fn().mockResolvedValue(new Response(delta('partial') + ending))
  expect(await fetchChatGPTResponse('synthetic', request, fetchImpl, signal)).toEqual({ error })
  expect(JSON.parse(fetchImpl.mock.calls[0][1].body)).not.toHaveProperty('reasoning')
})

test.each([
  [401, 'private', 'unauthorized'],
  [429, 'subscription_sharing_usage_limit_exceeded', 'usage-limit'],
  [403, 'subscription_sharing_usage_unavailable', 'usage-unavailable'],
  [403, 'subscription_sharing_user_not_eligible', 'plan-ineligible'],
  [404, 'model_not_found', 'model-unavailable'],
  [404, 'private', 'failed'],
  [429, 'private', 'rate-limit'],
  [400, 'context_length_exceeded', 'context-limit'],
  [400, 'private', 'failed'],
  [503, 'private', 'service-unavailable'],
])('sanitizes HTTP %i errors without retrying', async (status, code, error) => {
  const fetchImpl = vi.fn().mockResolvedValue(Response.json({ error: { code } }, { status }))
  expect(await fetchChatGPTResponse('synthetic', request, fetchImpl, signal)).toEqual({ error })
  expect(fetchImpl).toHaveBeenCalledTimes(1)
})

test.each([
  ['invalid_image', 'image-unavailable'],
  ['unsupported_image_input', 'image-unavailable'],
  ['context_length_exceeded', 'context-limit'],
  ['subscription_sharing_usage_limit_exceeded', 'usage-limit'],
])('image stream failure %s discards partial text without resending', async (code, error) => {
  const images = [{ name: 'test.png', mime: 'image/png', data: 'SGk=' }]
  const body = delta('Partial') + event({ type: 'response.failed', response: { error: { code } } })
  const fetchImpl = vi.fn().mockResolvedValueOnce(new Response(body))
  expect(await fetchChatGPTResponse('synthetic', { ...request, images }, fetchImpl, signal)).toEqual({ error })
  expect(fetchImpl).toHaveBeenCalledTimes(1)
})

test('an expired deadline discards even a late completed response', async () => {
  const controller = new AbortController()
  const fetchImpl = vi.fn(async () => {
    controller.abort(new DOMException('private', 'TimeoutError'))
    return new Response(delta('late') + completed)
  })
  expect(await fetchChatGPTResponse('synthetic', request, fetchImpl, controller.signal)).toEqual({ error: 'timeout' })
})
