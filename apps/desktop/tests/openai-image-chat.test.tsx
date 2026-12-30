import { act, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop, simulateKeyChange } from './desktop'

const prompt = 'Can you generate a random image?'
const model = 'gpt-6.2-sol'
const response = { reply: 'Created an image with OpenAI.', replyImage: true as const }
const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const charges = /OpenAI API charges apply/i

async function openAsk(plan = false) {
  localStorage.setItem('redstein.localImageCheckpoint', 'art.safetensors')
  const read = vi.fn().mockResolvedValue({ image })
  const listCheckpoints = vi.fn()
  vi.stubGlobal('localImages', { read, listCheckpoints })
  if (plan) {
    localStorage.setItem('chat.connection', 'chatgpt')
    vi.stubGlobal('chatGPTModelPreference', { read: async () => ({ accountKey: 'account-a', model }) })
    vi.stubGlobal('listChatGPTModels', async () => ({
      models: [{ slug: model, displayName: 'Plan model', reasoningEfforts: ['medium', 'high'] }],
    }))
  }
  const desktop = setupDesktop()
  let finish!: (result: typeof response) => void
  const generate = vi.fn<NonNullable<Window['generateOpenAIImage']>>(() =>
    new Promise(resolve => { finish = resolve }))
  vi.stubGlobal('generateOpenAIImage', generate)
  await screen.findByRole('button', { name: plan ? /current model Plan model/ : /current model GPT-6.2 Sol/ })
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  function expectNoFallback() {
    expect(desktop.bridge.askLlama).not.toHaveBeenCalled()
    expect(desktop.bridge.askRedstein).not.toHaveBeenCalled()
    expect(desktop.bridge.askChatGPT).not.toHaveBeenCalled()
    expect(listCheckpoints).not.toHaveBeenCalled()
  }
  return { ...desktop, generate, input, read, expectNoFallback, complete: () => act(async () => finish(response)) }
}

test('OpenAI API shows the charge notice before sending and opens the saved image in Canvas', async () => {
  const { user, input, generate, read, complete, bridge, chats, expectNoFallback } = await openAsk()
  await user.type(input, prompt)
  expect(await screen.findByText(charges)).toBeVisible()
  expect(generate).not.toHaveBeenCalled()
  await user.keyboard('{Enter}')
  await waitFor(() => expect(generate).toHaveBeenCalledOnce())
  const [id, request] = generate.mock.calls[0]
  expect(request).toEqual({ chatId: expect.any(String), model, prompt })
  expect(screen.getByRole('log')).toHaveTextContent('Creating image')
  expect(read).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await complete()
  await waitFor(() => expect(read).toHaveBeenCalledWith(request.chatId, id))
  expect(bridge.desktopChats.save).toHaveBeenCalledExactlyOnceWith(
    request.chatId, id, prompt, response.reply, model, undefined, undefined, { connection: 'openai-api', replyImage: true },
  )
  expect(chats.get(request.chatId)?.exchanges).toMatchObject([{ id, question: prompt, model, reply: response.reply }])
  expect(bridge.desktopChats.generateTitle).not.toHaveBeenCalled()
  expect(chats.get(request.chatId)?.exchanges[0].replyImage).toBe(true)
  expect(await screen.findByRole('complementary', { name: 'Image Canvas' })).toBeVisible()
  expectNoFallback()
})

test('Copy and Canvas read the original PNG before the saved preview enters view', async ({ onTestFinished }) => {
  const { user, chats, remount, read, generate, expectNoFallback } = await openAsk()
  const observe = vi.fn()
  vi.stubGlobal('IntersectionObserver', class {
    observe = observe
    disconnect() {}
  })
  vi.stubGlobal('ClipboardItem', class {
    constructor(readonly data: Record<string, Blob>) {}
    async getType(type: string) { return this.data[type] }
  })
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = () => 'blob:saved'
    static revokeObjectURL = vi.fn()
  })
  const write = vi.spyOn(navigator.clipboard, 'write').mockResolvedValue(undefined)
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  onTestFinished(() => {
    write.mockRestore()
    context.mockRestore()
  })
  chats.set('saved', {
    id: 'saved', title: 'Saved artwork', connection: 'openai-api',
    exchanges: [{ id: 'art', question: prompt, model, connection: 'openai-api', ...response }],
  })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Saved artwork' }))
  const copy = await screen.findByRole('button', { name: 'Copy original image' })
  expect(observe).toHaveBeenCalled()
  expect(read).not.toHaveBeenCalled()

  await user.click(copy)
  await waitFor(() => expect(write).toHaveBeenCalledOnce())
  expect(read).toHaveBeenCalledExactlyOnceWith('saved', 'art')
  const reader = new FileReader()
  reader.readAsDataURL(await write.mock.calls[0][0][0].getType('image/png'))
  await waitFor(() => expect(reader.result).toBe(`data:image/png;base64,${image}`))

  await user.click(screen.getByRole('button', { name: 'Open image in Canvas' }))
  const panel = await screen.findByRole('complementary', { name: 'Image Canvas' })
  expect(await within(panel).findByAltText('')).toHaveAttribute('src', 'blob:saved')
  expect(read).toHaveBeenCalledTimes(2)
  expect(read).toHaveBeenLastCalledWith('saved', 'art')
  expect(screen.queryByAltText('Generated image preview')).toBeNull()
  expect(generate).not.toHaveBeenCalled()
  expectNoFallback()
})

test('a failed API image request restores the draft without retrying or switching providers', async () => {
  const { user, input, generate, read, bridge, expectNoFallback } = await openAsk()
  generate.mockResolvedValueOnce({ error: 'Image generation unavailable.' })
  await user.type(input, prompt + '{Enter}')
  await screen.findByText(/Image generation unavailable/)
  expect(input).toHaveValue(prompt)
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(generate).toHaveBeenCalledOnce()
  expect(read).not.toHaveBeenCalled()
  expectNoFallback()
})

test('API disconnect restores the image prompt and ignores a late image without switching providers', async () => {
  const changeKey = simulateKeyChange()
  const { user, input, generate, complete, bridge, read, expectNoFallback } = await openAsk()
  await user.type(input, prompt + '{Enter}')
  await waitFor(() => expect(generate).toHaveBeenCalledOnce())
  await changeKey('disconnect')
  expect(input).toHaveValue(prompt)
  expect(screen.getByRole('alert')).toHaveTextContent(/may still be billed/i)
  await complete()
  expect(input).toHaveValue(prompt)
  expect(generate).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(read).not.toHaveBeenCalled()
  expect(screen.queryByRole('complementary', { name: 'Image Canvas' })).toBeNull()
  expectNoFallback()
})

test('stopping an API image restores the draft and ignores a late completion', async () => {
  const { user, input, generate, complete, bridge, read, expectNoFallback } = await openAsk()
  await user.type(input, prompt + '{Enter}')
  await waitFor(() => expect(generate).toHaveBeenCalledOnce())
  await user.click(screen.getByRole('button', { name: 'Stop response' }))
  expect(bridge.stopRedstein).toHaveBeenCalledWith(generate.mock.calls[0][0])
  await complete()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(input).toHaveValue(prompt)
  expect(read).not.toHaveBeenCalled()
  expect(screen.queryByRole('complementary', { name: 'Image Canvas' })).toBeNull()
  expectNoFallback()
})

test('ChatGPT plan image requests keep the prompt without using API billing or local generation', async () => {
  const { user, input, generate, bridge, expectNoFallback } = await openAsk(true)
  await user.type(input, prompt + '{Enter}')
  expect(await screen.findByText(/Image generation isn[’']t available through this ChatGPT connection/i)).toBeVisible()
  expect(input).toHaveValue(prompt)
  expect(screen.queryByText(charges)).toBeNull()
  expect(generate).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expectNoFallback()
})

test('asking for an image prompt stays a text request', async () => {
  const { user, input, generate, bridge } = await openAsk()
  await user.type(input, 'Generate an image prompt for a lighthouse')
  expect(screen.queryByText(charges)).toBeNull()
  await user.keyboard('{Enter}')
  await waitFor(() => expect(bridge.askRedstein).toHaveBeenCalledOnce())
  expect(generate).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
})

test('retrying a failed image save after API disconnect only repeats storage', async () => {
  const changeKey = simulateKeyChange()
  const { user, input, generate, complete, bridge, expectNoFallback } = await openAsk()
  bridge.desktopChats.save.mockResolvedValueOnce({ error: 'Could not save the image.' })
  await user.type(input, prompt + '{Enter}')
  await waitFor(() => expect(generate).toHaveBeenCalledOnce())
  await complete()
  await screen.findByRole('button', { name: 'Retry saving reply' })
  await changeKey('disconnect')
  expect(bridge.stopRedstein).not.toHaveBeenCalled()
  await user.click(await screen.findByRole('button', { name: 'Retry saving reply' }))
  expect(await screen.findByRole('complementary', { name: 'Image Canvas' })).toBeVisible()
  expect(bridge.desktopChats.save).toHaveBeenCalledTimes(2)
  expect(bridge.desktopChats.save.mock.calls[1]).toEqual(bridge.desktopChats.save.mock.calls[0])
  expect(generate).toHaveBeenCalledOnce()
  expectNoFallback()
})
