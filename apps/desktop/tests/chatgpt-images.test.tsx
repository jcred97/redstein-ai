import { act, fireEvent, renderHook, screen, waitFor, within } from '@testing-library/react'
import { expect, onTestFinished, test, vi } from 'vitest'
import { setupDesktop } from './desktop'
import * as images from '../src/chat/attachments/images/readLocalImage'
import { useChatSession } from '../src/chat/session/useChatSession'

const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const screenshot = () => new File(['raw'], 'clipboard', { type: 'image/png' })

async function setup() {
  localStorage.setItem('chat.connection', 'chatgpt')
  const account = { accountKey: 'account-a', model: 'gpt-6.2-sol' }
  vi.stubGlobal('chatGPTSignIn', { account: async () => ({ name: null, email: null, planAccess: true }) })
  vi.stubGlobal('chatGPTModelPreference', { read: async () => ({ ...account }), save: async () => ({ ok: true }) })
  vi.stubGlobal('listChatGPTModels', async () => ({ models: [{ slug: account.model, displayName: 'Plan model' }] }))
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:image')
    static revokeObjectURL = vi.fn()
  })
  const read = vi.spyOn(images, 'readLocalImage').mockImplementation(async (file, mime) => ({
    name: file.name, mime, size: file.size, width: 200, height: 100,
    image: new Blob(['pixels'], { type: mime === 'image/jpeg' ? mime : 'image/png' }),
  }))
  onTestFinished(() => read.mockRestore())
  const desktop = setupDesktop()
  await screen.findByRole('button', { name: /current model Plan model/ })
  fireEvent.paste(composer(), { clipboardData: { files: [screenshot()] } })
  await screen.findByRole('button', { name: 'Preview Screenshot.png' })
  return { ...desktop, account, read }
}

test('ChatGPT accepts a pasted screenshot alone and Stop restores the image without adding text', async () => {
  const { user, bridge } = await setup()
  await user.click(button('Send message'))
  await waitFor(() => expect(bridge.askChatGPT).toHaveBeenCalledOnce())
  expect(bridge.askChatGPT.mock.calls[0][1]).toMatchObject({
    prompt: 'Attached files', chatGPTImages: [{ name: 'Screenshot.png' }],
  })
  const log = within(screen.getByRole('log', { name: 'Conversation' }))
  expect(log.getByRole('img', { name: 'Screenshot.png' })).toBeVisible()
  expect(log.queryByLabelText('Your message')).toBeNull()
  expect(bridge.desktopChats.image).not.toHaveBeenCalled()
  await user.click(button('Stop response'))
  expect(composer()).toHaveValue('')
  expect(button('Preview Screenshot.png')).toBeEnabled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('ChatGPT previews a pasted image, sends it once, and reopens the saved image without resending it', async () => {
  const { user, bridge, planRequests, remount } = await setup()
  expect(composer()).toHaveAttribute('placeholder', 'Ask about this image…')
  expect(button('Send message')).toBeEnabled()
  expect(screen.getByText(/shares these images with ChatGPT/)).toBeVisible()
  await user.click(button('Preview Screenshot.png'))
  expect(within(screen.getByRole('dialog')).getByRole('img')).toBeVisible()
  expect(screen.queryByText('Read printed text')).toBeNull()
  await user.click(button('Close preview'))
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await user.type(composer(), 'What do you see?{Enter}')
  await waitFor(() => expect(bridge.askChatGPT).toHaveBeenCalledOnce())
  const [turnId, request] = bridge.askChatGPT.mock.calls[0]
  expect(request).toMatchObject({ accountKey: 'account-a', prompt: 'What do you see?', model: 'gpt-6.2-sol' })
  expect(request.chatGPTImages).toEqual([{
    name: 'Screenshot.png', mime: 'image/png', size: 6, image: Uint8Array.from('pixels', char => char.charCodeAt(0)),
  }])
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  bridge.desktopChats.image.mockResolvedValue({ mime: 'image/png', data: btoa('pixels') })
  await act(async () => planRequests[0].resolve({ reply: 'A chart.' }))
  await screen.findByRole('img', { name: 'Screenshot.png' })
  expect(bridge.desktopChats.save).toHaveBeenCalledExactlyOnceWith(
    request.chatId, turnId, request.prompt, 'A chart.', request.model, undefined, undefined,
    { connection: 'chatgpt', accountKey: 'account-a' })
  expect(bridge.desktopChats.image).toHaveBeenCalledWith(request.chatId, turnId, 0)
  remount()
  await user.click(await screen.findByRole('button', { name: 'What do you see?' }))
  await screen.findByRole('img', { name: 'Screenshot.png' })
  await user.type(composer(), 'Continue{Enter}')
  await waitFor(() => expect(bridge.askChatGPT).toHaveBeenCalledTimes(2))
  expect(bridge.askChatGPT.mock.calls[1][1]).toMatchObject({ previousTurnId: turnId, prompt: 'Continue' })
  expect(bridge.askChatGPT.mock.calls[1][1]).not.toHaveProperty('chatGPTImages')
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('a failed ChatGPT image send restores all files, converts WebP and keeps the retry manual', async () => {
  const { user, bridge, planRequests } = await setup()
  await user.upload(screen.getByLabelText('Choose attachments'), new File(['source'], 'map.webp', { type: 'image/webp' }))
  await screen.findByText('map.webp')
  fireEvent.drop(composer(), { dataTransfer: { files: [new File(['raw'], 'photo.JPG', { type: 'image/jpeg' })] } })
  await screen.findByText('photo.JPG')
  fireEvent.paste(composer(), { clipboardData: { files: [new File(['text'], 'notes.md')] } })
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose a PNG, JPEG or WebP image for ChatGPT.')
  await user.type(composer(), 'Compare{Enter}')
  await waitFor(() => expect(bridge.askChatGPT).toHaveBeenCalledOnce())
  const files = bridge.askChatGPT.mock.calls[0][1].chatGPTImages
  expect(files?.map(({ name, mime }) => [name, mime])).toEqual([
    ['Screenshot.png', 'image/png'], ['map.png', 'image/png'], ['photo.JPG', 'image/jpeg'],
  ])
  await act(async () => planRequests[0].resolve({ error: 'ChatGPT could not accept this image request.' }))
  expect(composer()).toHaveValue('Compare')
  expect(button('Preview map.webp')).toBeEnabled()
  expect(bridge.askChatGPT).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await user.click(button('Remove photo.JPG'))
  await user.click(button('Send message'))
  await waitFor(() => expect(bridge.askChatGPT).toHaveBeenCalledTimes(2))
  expect(bridge.askChatGPT.mock.calls[1][1].chatGPTImages).toEqual(files?.slice(0, 2))
  await user.click(button('Stop response'))
  expect(button('Preview Screenshot.png')).toBeEnabled()
  expect(composer()).toHaveValue('Compare')
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('retrying a ChatGPT image save loads the image only after success and never resends the prompt', async () => {
  const { user, bridge, planRequests } = await setup()
  bridge.desktopChats.save.mockResolvedValueOnce({ error: 'Local storage unavailable.' })
  bridge.desktopChats.image.mockResolvedValue({ mime: 'image/png', data: btoa('pixels') })
  await user.type(composer(), 'Describe{Enter}')
  await waitFor(() => expect(planRequests).toHaveLength(1))
  await act(async () => planRequests[0].resolve({ reply: 'A chart.' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Local storage unavailable.')
  expect(screen.getByRole('img', { name: 'Screenshot.png' })).toBeVisible()
  expect(bridge.desktopChats.image).not.toHaveBeenCalled()
  await user.click(button('Retry saving reply'))
  await waitFor(() => expect(bridge.desktopChats.image).toHaveBeenCalledOnce())
  expect(await screen.findByRole('img', { name: 'Screenshot.png' })).toBeVisible()
  expect(bridge.desktopChats.save).toHaveBeenCalledTimes(2)
  expect(bridge.askChatGPT).toHaveBeenCalledOnce()
})

test('switching a ChatGPT image draft to API blocks sending and switching back restores the draft', async () => {
  const { user, bridge } = await setup()
  await user.type(composer(), 'Private')
  await user.click(button(/current model Plan model/))
  await user.click(within(screen.getByRole('group', { name: 'ChatGPT connection' })).getByRole('button', { name: 'API' }))
  await user.click(await screen.findByRole('button', { name: 'GPT-6.2 Sol' }))
  expect(button('Send message')).toBeDisabled()
  expect(button('Attach files')).toBeDisabled()
  expect(composer()).toHaveAccessibleDescription(/different connection/)
  fireEvent.submit(composer().closest('form')!)
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await user.click(button(/current model GPT-6.2 Sol/))
  await user.click(within(screen.getByRole('group', { name: 'ChatGPT connection' })).getByRole('button', { name: 'ChatGPT' }))
  await user.click(await screen.findByRole('button', { name: 'Plan model' }))
  expect(button('Send message')).toBeEnabled()
  expect(composer()).toHaveValue('Private')
  expect(button('Preview Screenshot.png')).toBeEnabled()
})

test('a ChatGPT image draft cannot cross accounts, workspaces or connections even on direct submission', async () => {
  const ask = vi.fn()
  vi.stubGlobal('onRedsteinUpdate', () => () => {})
  for (const method of ['askLlama', 'askChatGPT', 'askRedstein', 'sendCodexMessage']) vi.stubGlobal(method, ask)
  const { result } = renderHook(() => useChatSession({ chatId: 'chat', initialExchanges: [], saveTurn: ask }))
  const file = { forChatGPT: true as const, image: new Blob(['test'], { type: 'image/png' }),
    name: 'chart.png', mime: 'image/png', width: 4, height: 2, size: 4 }
  act(() => {
    result.current.changeDraftFiles([file], 'chatgpt', 'account-a')
    result.current.changeQuestion('Check this')
  })
  const plan = { connection: 'chatgpt', accountKey: 'account-a', model: 'model' } as const
  await act(async () => {
    await result.current.sendPlan({ ...plan, accountKey: 'account-b' })
    await result.current.sendPlan({ ...plan, mode: 'codex' })
    await result.current.sendPlan({ ...plan, projectId: 'project' })
    await result.current.sendPlan({ connection: 'llama-cpp', model: 'local', visionSupported: true })
    await result.current.send({ connection: 'openai-api', model: 'api' }, ask)
  })
  expect(ask).not.toHaveBeenCalled()
  expect(result.current.draftFiles?.files).toEqual([file])
})
