import { act, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const model = '4a6f1200-13c5-4051-b30b-d1db8d471e51'
const checkpoint = 'art.safetensors'
const prompt = 'Can you generate a random image?'
const image = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='

async function localAsk(uncensored: boolean, ready = false) {
  const connection = uncensored ? 'llama-cpp-uncensored' : 'llama-cpp'
  localStorage.setItem('chat.connection', connection)
  localStorage.setItem('redstein.localImageCheckpoint', checkpoint)
  const entry = {
    id: model, name: 'Home', category: uncensored ? 'uncensored' : 'standard', status: 'available',
    redsteinStandard: !uncensored, redsteinUncensored: uncensored,
  }
  const load = vi.fn()
  const read = vi.fn().mockResolvedValue({ image })
  vi.stubGlobal('localImages', { listCheckpoints: vi.fn(), read })
  vi.stubGlobal('localModelLibrary', {
    list: async () => ({ models: [entry] }), load,
    runtimeStatus: async () => ready ? { phase: 'ready', id: model } : { phase: 'idle' },
  })
  const app = setupDesktop()
  await screen.findByRole('button', { name: 'Select model, current model Home' + (uncensored ? ' Uncensored' : '') })
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  return { ...app, input, connection, load, read }
}

test.each([false, true])('local image requests bypass text model loading and open Canvas, uncensored=%s', async uncensored => {
  const { user, input, bridge, connection, load, read, planRequests } = await localAsk(uncensored)
  await user.type(input, prompt + '{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  const [turnId, request] = bridge.askLlama.mock.calls[0]
  expect(request).toMatchObject({ chatId: expect.any(String), connection, model, prompt, imageCheckpoint: checkpoint })
  expect(load).not.toHaveBeenCalled()
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledBefore(bridge.askLlama)
  expect(screen.getByRole('log')).toHaveTextContent('Creating image')
  expect(input).toHaveAttribute('readonly')
  expect(read).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await act(async () => planRequests[0].resolve({ reply: 'Created an image locally.', replyImage: true }))
  await waitFor(() => expect(read).toHaveBeenCalledWith(request.chatId, turnId))
  expect(bridge.desktopChats.save).toHaveBeenCalledExactlyOnceWith(
    request.chatId, turnId, prompt, 'Created an image locally.', model, undefined, undefined, { connection },
  )
  expect(await screen.findByRole('complementary', { name: 'Image Canvas' })).toBeVisible()
  vi.stubGlobal('ClipboardItem', class {
    constructor(readonly data: Record<string, Blob>) {}
    async getType(type: string) { return this.data[type] }
  })
  const write = vi.spyOn(navigator.clipboard, 'write').mockResolvedValue(undefined)
  await user.click(screen.getByRole('button', { name: 'Copy original image' }))
  await waitFor(() => expect(write).toHaveBeenCalledOnce())
  expect(await write.mock.calls[0][0][0].getType('image/png')).toMatchObject({ type: 'image/png', size: atob(image).length })
  write.mockRestore()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

test('a failed image request restores the draft without sending it to another provider', async () => {
  const { user, input, bridge, load, read } = await localAsk(true)
  bridge.askLlama.mockResolvedValueOnce({ error: 'ComfyUI is unavailable.' })
  await user.type(input, prompt + '{Enter}')
  await screen.findByText(/ComfyUI is unavailable/)
  expect(input).toHaveValue(prompt)
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(bridge.askLlama).toHaveBeenCalledOnce()
  expect(load).not.toHaveBeenCalled()
  expect(read).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

test('a missing folder-only file explains how to restore the original in the transcript and Canvas', async () => {
  const { user, input, bridge, read, planRequests } = await localAsk(false)
  const error = 'Restore the original PNG in its saved folder and reopen the chat.'
  read.mockResolvedValue({ error })
  await user.type(input, prompt + '{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  await act(async () => planRequests[0].resolve({ reply: 'Created an image locally.', replyImage: true }))
  await waitFor(() => expect(screen.getAllByText(error)).toHaveLength(2))
  expect(screen.getByRole('button', { name: 'Download PNG' })).toBeDisabled()
})

test('ordinary text stays on the local language model with image generation enabled', async () => {
  const { user, input, bridge, read } = await localAsk(false, true)
  await user.type(input, 'Tell me a story{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  expect(bridge.askLlama.mock.calls[0][1].imageCheckpoint).toBeUndefined()
  expect(read).not.toHaveBeenCalled()
})

async function askForSmiley(uncensored: boolean) {
  const app = await localAsk(uncensored, true)
  await app.user.type(app.input, 'Generate a smiley{Enter}')
  await waitFor(() => expect(app.bridge.askLlama).toHaveBeenCalledOnce())
  const [previousTurnId, request] = app.bridge.askLlama.mock.calls[0]
  expect(request.imageCheckpoint).toBeUndefined()
  await act(async () => app.planRequests[0].resolve({ reply: ':) What style would you like?' }))
  await waitFor(() => expect(app.bridge.desktopChats.save).toHaveBeenCalledOnce())
  return { ...app, previousTurnId, chatId: request.chatId }
}

test.each(['An image', 'An image of it'])('Uncensored uses the saved smiley for "%s" and opens Canvas', async followUp => {
  const { user, input, bridge, connection, previousTurnId, chatId, planRequests, read, chats } = await askForSmiley(true)
  await user.type(input, followUp + '{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledTimes(2))
  const [turnId, request] = bridge.askLlama.mock.calls[1]
  expect(request).toMatchObject({
    chatId, previousTurnId, connection, model, prompt: followUp, imageSubject: 'a smiley', imageCheckpoint: checkpoint,
  })
  expect(screen.getByRole('log')).toHaveTextContent('Creating image')
  await act(async () => planRequests[1].resolve({ reply: 'Created an image locally.', replyImage: true }))
  await waitFor(() => expect(read).toHaveBeenCalledWith(chatId, turnId))
  expect(await screen.findByRole('complementary', { name: 'Image Canvas' })).toBeVisible()
  expect(chats.get(chatId)?.exchanges.map(turn => turn.question)).toEqual(['Generate a smiley', followUp])
  expect(bridge.generateOpenAIImage).not.toHaveBeenCalled()
})

test('a local image clarification without a checkpoint stays in the composer', async () => {
  const { user, input, bridge } = await askForSmiley(false)
  localStorage.removeItem('redstein.localImageCheckpoint')
  await user.type(input, 'An image{Enter}')
  expect(screen.getByText(/choose an image checkpoint/i)).toBeVisible()
  expect(input).toHaveValue('An image')
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  expect(bridge.askLlama).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(bridge.generateOpenAIImage).not.toHaveBeenCalled()
})

test.each(['An ASCII image', 'An emoji image'])('the smiley follow-up "%s" remains a text request', async followUp => {
  const { user, input, bridge, previousTurnId } = await askForSmiley(true)
  await user.type(input, followUp + '{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledTimes(2))
  const request = bridge.askLlama.mock.calls[1][1]
  expect(request).toMatchObject({ previousTurnId, prompt: followUp })
  expect(request.imageCheckpoint).toBeUndefined()
  expect(request.imageSubject).toBeUndefined()
})

test.each([false, true])('a missing checkpoint keeps the image prompt until setup, uncensored=%s', async uncensored => {
  const { user, input, bridge, load } = await localAsk(uncensored)
  const text = 'Generate a random image for me'
  localStorage.removeItem('redstein.localImageCheckpoint')
  await user.type(input, text + '{Enter}')
  expect(screen.getByText(/choose an image checkpoint/i)).toBeVisible()
  expect(input).toHaveValue(text)
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.generateOpenAIImage).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
  localStorage.setItem('redstein.localImageCheckpoint', checkpoint)
  act(() => { window.dispatchEvent(new Event('local-image-settings')) })
  expect(input).toHaveValue(text)
  expect(bridge.askLlama).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  expect(bridge.askLlama.mock.calls[0][1]).toMatchObject({ prompt: text, imageCheckpoint: checkpoint })
  expect(load).not.toHaveBeenCalled()
})

test('missing image bridge never sends the request as text', async () => {
  const { user, input, bridge } = await localAsk(true, true)
  vi.stubGlobal('localImages', undefined)
  await user.type(input, 'Generate a random image in Canvas{Enter}')
  expect(screen.getByText(/choose an image checkpoint/i)).toBeVisible()
  expect(bridge.askLlama).not.toHaveBeenCalled()
})
