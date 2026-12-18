import { expect, test, vi } from 'vitest'
import { checkChatGPT } from '../electron/auth/chatgpt-check.cjs'

function setup() {
  return {
    modelPreference: vi.fn().mockResolvedValue({
      accountKey: 'account', model: 'plan-model', efforts: { 'plan-model': 'medium' },
    }),
    requestText: vi.fn().mockResolvedValue({ text: 'Hello, Redstein!' }),
  }
}

test('the live check sends only its fixed prompt with the saved ChatGPT selection', async () => {
  const signIn = setup()
  const result = await checkChatGPT(signIn)
  expect(result.ok).toBe(true)
  expect(signIn.requestText.mock.calls).toEqual([[{
    accountKey: 'account', model: 'plan-model', effort: 'medium',
    prompt: 'Reply with exactly "Hello, Redstein!"',
  }]])
  expect(result.message).not.toContain('Hello, Redstein!')
})

test('the check never guesses an account or model', async () => {
  const signIn = setup()
  signIn.modelPreference.mockResolvedValueOnce({ model: null }).mockRejectedValueOnce(new Error('private'))
  expect((await checkChatGPT(signIn)).ok).toBe(false)
  const failed = await checkChatGPT(signIn)
  expect(failed.ok).toBe(false)
  expect(failed.message).not.toContain('private')
  expect(signIn.requestText).not.toHaveBeenCalled()
})

test.each([
  ['model-unavailable', 'ChatGPT model'],
  ['catalog-unavailable', 'load ChatGPT models'],
  ['effort-unavailable', 'intelligence level'],
  ['plan-ineligible', 'not eligible'],
  ['usage-limit', 'usage limit'],
  ['rate-limit', 'Too many'],
  ['usage-unavailable', 'temporarily unavailable'],
  ['service-unavailable', 'temporarily unavailable'],
])('the check explains %s without retrying', async (error, reason) => {
  const signIn = setup()
  signIn.requestText.mockResolvedValue({ error })
  const result = await checkChatGPT(signIn)
  expect(result.ok).toBe(false)
  expect(result.message).toContain(reason)
  expect(signIn.requestText).toHaveBeenCalledTimes(1)
})

test.each([{ text: 'private' }, { error: 'incomplete' }])(
  'the check reports failure without printing or retrying %o', async response => {
    const signIn = setup()
    signIn.requestText.mockResolvedValue(response)
    const result = await checkChatGPT(signIn)
    expect(result.ok).toBe(false)
    expect(result.message).not.toContain('private')
    expect(signIn.requestText).toHaveBeenCalledTimes(1)
  }
)
