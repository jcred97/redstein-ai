import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, onTestFinished, test, vi } from 'vitest'
import type { LocalImageDraft } from '../src/bridge/attachments'
import * as images from '../src/chat/attachments/images/readLocalImage'
import { setupDesktop } from './desktop'

const input = () => screen.getByRole('textbox', { name: 'Message Redstein' })
const picker = () => screen.getByLabelText('Choose attachments')
const button = (name: string) => screen.getByRole('button', { name })
const scene = () => new File(['webp'], 'scene.webp', { type: 'image/webp' })
const gemma = 'Gemma 4 12B'
const qwen = 'Qwen 3.5 9B Uncensored'
const custom = 'Custom model'
const gemmaId = crypto.randomUUID()
const qwenId = crypto.randomUUID()
const bytes = (text: string) => Uint8Array.from(text, character => character.charCodeAt(0))
const preparedScene = {
  name: 'scene.webp', mime: 'image/webp', size: 4, image: bytes('prepared'),
}

async function setup(uncensored = false) {
  const models = [
    { id: gemmaId, name: gemma, category: 'standard', redsteinStandard: true, status: 'available' },
    { id: qwenId, name: qwen, category: 'uncensored', redsteinUncensored: true, status: 'available' },
    { id: 'custom', name: custom, category: 'standard', status: 'available' },
  ]
  const runtimeStatus = vi.fn().mockResolvedValue({ phase: 'idle' })
  const load = vi.fn(async (id: string, _backend: string, vision?: true) => {
    const ready = { phase: 'ready', id, vision }
    runtimeStatus.mockResolvedValue(ready)
    return ready
  })
  vi.stubGlobal('localModelLibrary', { list: async () => ({ models }), load, runtimeStatus })
  localStorage.setItem('chat.connection', uncensored ? 'llama-cpp-uncensored' : 'llama-cpp')
  const read = vi.spyOn(images, 'readLocalImage').mockImplementation(async (file, mime) => ({
    name: file.name, size: file.size, mime, width: 640, height: 480,
    image: new Blob([mime === 'image/webp' ? 'prepared' : mime], { type: mime === 'image/jpeg' ? mime : 'image/png' }),
  }))
  onTestFinished(() => { read.mockRestore() })
  let serial = 0
  const create = vi.fn().mockImplementation(() => 'blob:local-' + ++serial)
  const revoke = vi.fn()
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = create
    static revokeObjectURL = revoke
  })
  const { user, bridge, chats, planRequests, remount } = setupDesktop()
  const selected = (name: string) => screen.findByRole('button', { name: 'Select model, current model ' + name })
  await selected(uncensored ? qwen : gemma)

  async function choose(provider: string, model: string) {
    await user.click(screen.getByRole('button', { name: /Select model, current model/ }))
    const menu = within(screen.getByRole('group', { name: 'Select model' }))
    const providers = within(menu.getByRole('group', { name: 'AI providers' }))
    await user.click(providers.getByRole('button', { name: provider }))
    await user.click(await menu.findByRole('button', { name: model }))
    await selected(model)
  }

  return { user, bridge, chats, planRequests, remount, choose, read, create, revoke, load }
}

test.each([false, true])('only the current question receives a mixed local image draft, uncensored=%s', async uncensored => {
  const { user, bridge, chats, planRequests, remount, read, load, revoke } = await setup(uncensored)
  expect(button('Attach files').title).toContain('PNG, JPEG or WebP')
  await user.upload(picker(), [new File(['note'], 'notes.txt'), scene()])
  await screen.findByRole('img', { name: 'scene.webp' })
  fireEvent.drop(input(), { dataTransfer: { files: [new File(['picture'], 'photo.JPG')] } })
  await screen.findByRole('img', { name: 'photo.JPG' })
  const shot = new File(['shot'], 'clipboard', { type: 'image/png' })
  fireEvent.paste(input(), { clipboardData: { files: [shot] } })
  await screen.findByRole('img', { name: 'Screenshot.png' })
  expect(read.mock.calls.map(([file, mime]) => [file.name, mime])).toEqual([
    ['scene.webp', 'image/webp'], ['photo.JPG', 'image/jpeg'], ['Screenshot.png', 'image/png'],
  ])
  expect(screen.getByText('Understand image')).toBeVisible()
  expect(input()).toHaveAccessibleDescription(/Understand image.*local model.*one message.*saves only your question and reply/)
  await user.type(input(), '   {Enter}')
  expect(button('Send message')).toBeDisabled()
  fireEvent.submit(input().closest('form')!)
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  await user.clear(input())
  await user.type(input(), 'Review{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  const id = uncensored ? qwenId : gemmaId
  const connection = uncensored ? 'llama-cpp-uncensored' : 'llama-cpp'
  const [turnId, request] = bridge.askLlama.mock.calls[0]
  expect(load).toHaveBeenCalledExactlyOnceWith(id, 'auto', true)
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledBefore(bridge.askLlama)
  expect(request).toMatchObject({ prompt: 'Review', connection, model: id })
  expect(request.localFiles).toEqual([
    { name: 'notes.txt', mime: 'text/plain', size: 4, data: btoa('note') },
    preparedScene,
    { name: 'photo.JPG', mime: 'image/jpeg', size: 7, image: bytes('image/jpeg') },
    { name: 'Screenshot.png', mime: 'image/png', size: 4, image: bytes('image/png') },
  ])
  expect(revoke).toHaveBeenCalledTimes(3)
  expect(screen.queryByText('Understand image')).toBeNull()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await act(async () => planRequests[0].resolve({ reply: 'Reviewed.' }))
  await waitFor(() => expect(chats.get(request.chatId)?.exchanges).toHaveLength(1))
  expect(bridge.desktopChats.save.mock.calls[0].slice(2, 6)).toEqual(['Review', 'Reviewed.', id, undefined])
  expect(JSON.stringify(chats.get(request.chatId))).not.toMatch(/notes\.txt|scene\.webp|photo\.JPG|Screenshot\.png|prepared|localFiles/)
  remount()
  await user.click(await screen.findByRole('button', { name: 'Review' }))
  await screen.findByText('Reviewed.')
  expect(screen.queryByText('scene.webp')).toBeNull()
  await user.type(input(), 'Follow up{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledTimes(2))
  expect(bridge.askLlama.mock.calls[1][1]).toEqual({
    chatId: request.chatId, connection, model: id, previousTurnId: turnId, prompt: 'Follow up',
  })
  expect(load).toHaveBeenCalledOnce()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

test('thumbnail and preview use the same prepared blob and release both URLs on navigation', async () => {
  const { user, read, create, revoke } = await setup()
  await user.type(input(), 'Private')
  await user.upload(picker(), scene())
  const thumbnail = await screen.findByRole('img', { name: 'scene.webp' })
  const prepared = (await read.mock.results[0].value).image
  expect(create.mock.calls[0][0]).toBe(prepared)
  expect(thumbnail).toHaveAttribute('src', 'blob:local-1')
  await user.click(button('Preview scene.webp'))
  const preview = screen.getByRole('dialog', { name: 'Attachment preview' })
  expect(within(preview).getByRole('img')).toHaveAttribute('src', 'blob:local-2')
  expect(create.mock.calls[1][0]).toBe(prepared)
  expect(preview).toHaveTextContent('WEBP · 4 B')
  expect(preview).toHaveTextContent('640 × 480 px · Converted to PNG · 8 B')
  fireEvent.click(button('New chat'))
  expect(preview).not.toHaveAttribute('open')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByText('scene.webp')).toBeNull()
  expect(revoke).toHaveBeenCalledWith('blob:local-1')
  expect(revoke).toHaveBeenCalledWith('blob:local-2')
  await user.click(button('Draft · Private'))
  expect(await screen.findByRole('img', { name: 'scene.webp' })).toHaveAttribute('src', 'blob:local-3')
  expect(create.mock.calls[2][0]).toBe(prepared)
  expect(read).toHaveBeenCalledOnce()
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.click(button('Remove scene.webp'))
  expect(revoke).toHaveBeenCalledWith('blob:local-3')
  expect(screen.queryByText('Understand image')).toBeNull()
  expect(input()).toHaveValue('Private')
  expect(button('Send message')).toBeEnabled()
})

test('local previews survive model switches and cannot be forwarded to the API', async () => {
  const { user, bridge, choose, load } = await setup()
  await user.upload(picker(), scene())
  await screen.findByText('scene.webp')
  await user.type(input(), 'Private')
  await choose('Uncensored', qwen)
  expect(input()).toHaveAccessibleDescription(/Understand image/)
  expect(button('Send message')).toBeEnabled()
  await choose('ChatGPT', 'GPT-6.2 Sol')
  expect(input()).toHaveAccessibleDescription(/selected for a different connection/)
  expect(screen.queryByText('Understand image')).toBeNull()
  expect(button('Send message')).toBeDisabled()
  expect(button('Attach files')).toBeDisabled()
  await user.type(input(), '{Enter}')
  fireEvent.submit(input().closest('form')!)
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
  await choose('Local', gemma)
  expect(input()).toHaveValue('Private')
  expect(button('Preview scene.webp')).toBeEnabled()
  await user.click(button('Send message'))
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  expect(bridge.askLlama.mock.calls[0][1].localFiles).toEqual([preparedScene])
})

test('an unsupported model keeps the draft until the user selects a vision model or removes the image', async () => {
  const { user, bridge, choose, load } = await setup()
  await choose('Local', custom)
  await user.upload(picker(), scene())
  await screen.findByText('scene.webp')
  await user.type(input(), 'Describe this{Enter}')
  expect(input()).toHaveAccessibleDescription(/Understand image.*cannot read images.*Gemma.*Qwen.*remove the images/)
  expect(button('Send message')).toBeDisabled()
  fireEvent.submit(input().closest('form')!)
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
  await choose('Uncensored', qwen)
  expect(input()).toHaveValue('Describe this')
  expect(button('Preview scene.webp')).toBeEnabled()
  expect(button('Send message')).toBeEnabled()
  expect(load).not.toHaveBeenCalled()
  await choose('Local', custom)
  await user.click(button('Remove scene.webp'))
  expect(button('Send message')).toBeEnabled()
  expect(input()).toHaveValue('Describe this')
})

test.each([
  ['Open canvas', 'Open canvas', /Remove the images to open Canvas/],
  ['/image a cat', 'Send message', /Remove attachments to generate an image/],
] as const)('local image drafts do not invoke %s', async (prompt, action, guidance) => {
  const { user, bridge, load } = await setup()
  await user.upload(picker(), scene())
  await screen.findByText('scene.webp')
  await user.type(input(), prompt + '{Enter}')
  expect(screen.getByText(guidance)).toBeVisible()
  expect(button(action)).toBeDisabled()
  expect(input()).toHaveValue(prompt)
  expect(button('Preview scene.webp')).toBeEnabled()
  expect(screen.queryByText('Understand image')).toBeNull()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.generateOpenAIImage).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
})

test('a late image conversion cannot attach after switching to the API', async () => {
  const { user, read, choose, create } = await setup()
  let finish!: (image: LocalImageDraft) => void
  read.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  await user.type(input(), 'Review')
  await user.upload(picker(), scene())
  await waitFor(() => expect(read).toHaveBeenCalledOnce())
  expect(button('Send message')).toBeDisabled()
  await choose('ChatGPT', 'GPT-6.2 Sol')
  expect(read.mock.calls[0][2]?.aborted).toBe(true)
  await act(async () => finish({ name: 'scene.webp', mime: 'image/webp', size: 4, image: scene(), width: 3, height: 2 }))
  expect(create).not.toHaveBeenCalled()
  expect(screen.queryByText('scene.webp')).toBeNull()
  expect(input()).toHaveValue('Review')
  expect(button('Send message')).toBeEnabled()
})
