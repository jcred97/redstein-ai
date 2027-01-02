import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, onTestFinished, test, vi } from 'vitest'
import type { LocalImageDraft } from '../src/bridge/attachments'
import * as images from '../src/chat/attachments/images/readLocalImage'
import * as print from '../src/chat/attachments/images/readPrintedText'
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
    { id: gemmaId, name: gemma, category: 'standard', redsteinStandard: true, visionSupported: true, status: 'available' },
    { id: qwenId, name: qwen, category: 'uncensored', redsteinUncensored: true, visionSupported: true, status: 'available' },
    { id: 'custom', name: custom, category: 'standard', status: 'available' },
  ]
  const runtimeStatus = vi.fn().mockResolvedValue({ phase: 'idle' })
  async function readyModel(id: string, _backend: string, vision?: true) {
    const ready = { phase: 'ready', id, vision }
    runtimeStatus.mockResolvedValue(ready)
    return ready
  }
  const load = vi.fn(readyModel)
  const switchModel = vi.fn((_from: string, ...args: Parameters<typeof readyModel>) => readyModel(...args))
  vi.stubGlobal('localModelLibrary', { list: async () => ({ models }), load, switchModel, runtimeStatus })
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
    await user.click(screen.getByRole('button', { name: /^Select model(, current model |$)/ }))
    const menu = within(screen.getByRole('group', { name: 'Select model' }))
    const providers = within(menu.getByRole('group', { name: 'AI providers' }))
    await user.click(providers.getByRole('button', { name: provider }))
    await user.click(await menu.findByRole('button', { name: model }))
    await selected(model)
  }

  return { user, bridge, chats, planRequests, remount, choose, read, create, revoke, load, switchModel, models }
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
  expect(input()).toHaveAccessibleDescription(/Understand image.*local model.*one message.*Saved replies may quote the files/)
  expect(button('Send message')).toBeEnabled()
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  await user.type(input(), 'Review{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  const id = uncensored ? qwenId : gemmaId
  const connection = uncensored ? 'llama-cpp-uncensored' : 'llama-cpp'
  const [turnId, request] = bridge.askLlama.mock.calls[0]
  expect(load).toHaveBeenCalledExactlyOnceWith(id, 'auto', true, expect.any(String))
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledBefore(bridge.askLlama)
  expect(request).toMatchObject({ prompt: 'Review', connection, model: id })
  expect(request.localFiles).toEqual([
    { name: 'notes.txt', mime: 'text/plain', size: 4, data: btoa('note') },
    preparedScene,
    { name: 'photo.JPG', mime: 'image/jpeg', size: 7, image: bytes('image/jpeg') },
    { name: 'Screenshot.png', mime: 'image/png', size: 4, image: bytes('image/png') },
  ])
  expect(revoke).toHaveBeenCalledTimes(3)
  const log = within(screen.getByRole('log', { name: 'Conversation' }))
  expect(log.getByText('notes.txt')).toBeVisible()
  expect(log.getByRole('img', { name: 'scene.webp' })).toBeVisible()
  expect(log.getByRole('img', { name: 'photo.JPG' })).toBeVisible()
  expect(log.getByRole('img', { name: 'Screenshot.png' })).toBeVisible()
  expect(screen.queryByText('Understand image')).toBeNull()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await act(async () => planRequests[0].resolve({ reply: 'Reviewed.' }))
  await waitFor(() => expect(chats.get(request.chatId)?.exchanges).toHaveLength(1))
  expect(bridge.desktopChats.save.mock.calls[0].slice(2, 6)).toEqual(['Review', 'Reviewed.', id, undefined])
  expect(JSON.stringify(chats.get(request.chatId))).not.toMatch(/notes\.txt|scene\.webp|photo\.JPG|Screenshot\.png|prepared|localFiles/)
  await user.click(log.getByRole('button', { name: 'Preview Screenshot.png' }))
  expect(within(screen.getByRole('dialog', { name: 'Attachment preview' })).getByRole('img')).toBeVisible()
  await user.click(button('Close preview'))
  await user.click(button('New chat'))
  await user.click(await screen.findByRole('button', { name: 'Review' }))
  expect(await screen.findByRole('img', { name: 'Screenshot.png' })).toBeVisible()
  remount()
  await user.click(await screen.findByRole('button', { name: 'Review' }))
  await screen.findByText('Reviewed.')
  expect(screen.queryByText('scene.webp')).toBeNull()
  expect(screen.queryByRole('img', { name: 'Screenshot.png' })).toBeNull()
  await user.type(input(), 'Follow up{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledTimes(2))
  expect(bridge.askLlama.mock.calls[1][1]).toEqual({
    chatId: request.chatId, connection, model: id, previousTurnId: turnId, prompt: 'Follow up',
  })
  expect(load).toHaveBeenCalledOnce()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

test.each([false, true])('a pasted screenshot can be the whole message, uncensored=%s', async uncensored => {
  const { user, bridge, planRequests, chats } = await setup(uncensored)
  const shot = new File(['shot'], 'clipboard', { type: 'image/png' })
  fireEvent.paste(input(), { clipboardData: { files: [shot] } })
  await screen.findByRole('img', { name: 'Screenshot.png' })
  if (uncensored) await user.click(button('Send message'))
  else await user.type(input(), '   {Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  const request = bridge.askLlama.mock.calls[0][1]
  expect(request.prompt).toBe('Attached files')
  expect(request.localFiles).toEqual([{ name: 'Screenshot.png', mime: 'image/png', size: 4, image: bytes('image/png') }])
  await act(async () => planRequests[0].resolve({ reply: 'A screenshot.' }))
  await waitFor(() => expect(chats.get(request.chatId)?.exchanges).toHaveLength(1))
  const log = within(screen.getByRole('log', { name: 'Conversation' }))
  expect(log.getByRole('img', { name: 'Screenshot.png' })).toBeVisible()
  expect(log.queryByLabelText('Your message')).toBeNull()
  expect(log.queryByRole('button', { name: 'Copy message' })).toBeNull()
  expect(button('Send message')).toBeDisabled()
  expect(JSON.stringify(chats.get(request.chatId))).not.toContain('Screenshot.png')
})

async function approvePrint(user: Awaited<ReturnType<typeof setup>>['user'], corrected: string) {
  const scan = vi.spyOn(print, 'readPrintedText').mockResolvedValue('Original scan')
  onTestFinished(() => { scan.mockRestore() })
  await user.click(await screen.findByRole('button', { name: 'Preview scene.webp' }))
  await user.click(button('Read printed text'))
  const editor = await screen.findByRole('textbox', { name: 'Printed text' })
  expect(editor).toHaveValue('Original scan')
  expect(input()).toHaveAccessibleDescription(/Review needed/)
  expect(button('Send message')).toBeDisabled()
  fireEvent.change(editor, { target: { value: corrected } })
  await user.click(button('Use text'))
  expect(screen.getByText('Text only')).toBeVisible()
}

test.each([false, true])('sends approved text with no projector, uncensored=%s', async uncensored => {
  const { user, bridge, load, choose, planRequests, chats } = await setup(uncensored)
  if (!uncensored) await choose('Local', custom)
  await user.type(input(), 'Find the shipment')
  await user.upload(picker(), scene())
  await approvePrint(user, 'Shipment A-42')
  expect(input()).toHaveAccessibleDescription(/Read printed text.*approved text/)
  expect(load).not.toHaveBeenCalled()
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  await user.click(button('Send message'))
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  expect(load).toHaveBeenCalledExactlyOnceWith(uncensored ? qwenId : 'custom', 'auto', undefined, expect.any(String))
  const request = bridge.askLlama.mock.calls[0][1]
  expect(request.localFiles).toEqual([{ name: 'scene.webp', mime: 'image/webp', size: 4, printedText: 'Shipment A-42' }])
  await act(async () => planRequests[0].resolve({ reply: 'Found.' }))
  await waitFor(() => expect(chats.get(request.chatId)?.exchanges).toHaveLength(1))
  expect(JSON.stringify(chats.get(request.chatId))).not.toMatch(/Original scan|A-42|scene\.webp|printedText/)
  await user.type(input(), 'Next{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledTimes(2))
  expect(bridge.askLlama.mock.calls[1][1]).not.toHaveProperty('localFiles')
})

test('the notice tracks both image modes alongside text files and selected ranges', async () => {
  const { user, bridge, load } = await setup()
  bridge.previewLocalSheet.mockResolvedValue({ text: 'Local total: 3', total: '3' })
  await user.upload(picker(), [
    scene(), new File(['pic'], 'map.png'), new File(['memo'], 'note.md'), new File(['1,2'], 'rows.csv'),
  ])
  await user.type(await screen.findByRole('textbox', { name: 'Range' }), 'A1:B1')
  await waitFor(() => expect(button('Attach range')).toBeEnabled())
  await user.click(button('Attach range'))
  await screen.findByText('rows.csv')
  expect(input()).toHaveAccessibleDescription(/images set to Understand image.*text file contents.*selected spreadsheet ranges/)
  await approvePrint(user, 'Parcel 53')
  expect(input()).toHaveAccessibleDescription(/approved text from images marked Text only.*images set to Understand image/)
  expect(input()).toHaveAccessibleDescription(/text file contents.*selected spreadsheet ranges/)
  await user.click(button('Remove map.png'))
  expect(input()).toHaveAccessibleDescription(/approved text from images marked Text only.*text file contents.*selected spreadsheet ranges/)
  expect(input()).not.toHaveAccessibleDescription(/Understand image/)
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(load).not.toHaveBeenCalled()
})

test('approved text stays local when switching and a second image still needs vision', async () => {
  const { user, bridge, load, choose } = await setup()
  await user.type(input(), 'Compare')
  await user.upload(picker(), [scene(), new File(['pic'], 'map.png')])
  await approvePrint(user, 'Parcel 53')
  expect(input()).toHaveAccessibleDescription(/Understand image.*Read printed text/)
  await choose('Local', custom)
  expect(button('Send message')).toBeDisabled()
  await choose('ChatGPT', 'GPT-6.2 Sol')
  expect(button('Send message')).toBeDisabled()
  fireEvent.submit(input().closest('form')!)
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  await choose('Local', gemma)
  await user.click(button('Send message'))
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  expect(load).toHaveBeenCalledExactlyOnceWith(gemmaId, 'auto', true, expect.any(String))
  expect(bridge.askLlama.mock.calls[0][1].localFiles).toEqual([
    { name: 'scene.webp', mime: 'image/webp', size: 4, printedText: 'Parcel 53' },
    { name: 'map.png', mime: 'image/png', size: 3, image: bytes('image/png') },
  ])
})

test('Stop restores both image modes for a manual retry on another local model', async () => {
  const { user, bridge, choose, switchModel, planRequests, chats, remount } = await setup()
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true)
  vi.stubGlobal('confirm', confirm)
  await user.upload(picker(), [scene(), new File(['pic'], 'map.png')])
  await approvePrint(user, 'Corrected ID 321')
  fireEvent.change(input(), { target: { value: 'Locate parcel' } })
  await user.click(button('Send message'))
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledOnce())
  const [firstId, first] = bridge.askLlama.mock.calls[0]
  expect(first.model).toBe(gemmaId)
  let finishStop!: () => void
  bridge.stopRedstein.mockImplementationOnce(() => new Promise<void>(resolve => { finishStop = resolve }))
  await user.click(button('Stop response'))
  expect(bridge.stopRedstein).toHaveBeenCalledExactlyOnceWith(firstId)
  expect(button('Send message')).toBeDisabled()
  expect(input()).toHaveValue('Locate parcel')
  expect(button('Preview scene.webp')).toHaveAccessibleDescription('Text only')
  expect(button('Preview map.png')).toBeVisible()
  await act(async () => finishStop())
  await choose('Uncensored', qwen)
  expect(confirm).not.toHaveBeenCalled()
  await user.click(button('Send message'))
  await waitFor(() => expect(confirm).toHaveBeenCalledOnce())
  expect(switchModel).not.toHaveBeenCalled()
  expect(bridge.askLlama).toHaveBeenCalledOnce()
  expect(input()).toHaveValue('Locate parcel')

  await user.click(button('Send message'))
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledTimes(2))
  expect(switchModel).toHaveBeenCalledExactlyOnceWith(gemmaId, qwenId, 'auto', true, expect.any(String))
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledOnce()
  const [retryId, retry] = bridge.askLlama.mock.calls[1]
  expect(retryId).not.toBe(firstId)
  expect(retry).toEqual({ ...first, connection: 'llama-cpp-uncensored', model: qwenId })
  expect(print.readPrintedText).toHaveBeenCalledOnce()
  expect(retry.localFiles).toEqual([
    { name: 'scene.webp', mime: 'image/webp', size: 4, printedText: 'Corrected ID 321' },
    { name: 'map.png', mime: 'image/png', size: 3, image: bytes('image/png') },
  ])
  await act(async () => planRequests[0].resolve({ reply: 'Late answer' }))
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(screen.queryByText('Late answer')).toBeNull()
  await act(async () => planRequests[1].resolve({ reply: 'Located.' }))
  await waitFor(() => expect(chats.get(first.chatId)?.exchanges).toHaveLength(1))
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save.mock.calls[0].slice(0, 6)).toEqual([
    first.chatId, retryId, 'Locate parcel', 'Located.', qwenId, undefined,
  ])
  expect(JSON.stringify(bridge.desktopChats.save.mock.calls)).not.toMatch(/Original scan|Corrected ID|scene\.webp|map\.png|localFiles/)
  remount()
  await user.click(await screen.findByRole('button', { name: 'Locate parcel' }))
  await screen.findByText('Located.')
  await user.type(input(), 'Next{Enter}')
  await waitFor(() => expect(bridge.askLlama).toHaveBeenCalledTimes(3))
  expect(bridge.askLlama.mock.calls[2][1]).toEqual({
    chatId: first.chatId, previousTurnId: retryId, connection: 'llama-cpp-uncensored', model: qwenId, prompt: 'Next',
  })
})

test.each([false, true])('image previews zoom without switching to OCR or sending, uncensored=%s', async uncensored => {
  const { user, bridge } = await setup(uncensored)
  fireEvent.paste(input(), { clipboardData: { files: [scene()] } })
  await screen.findByPlaceholderText('Ask about this image…')
  expect(button('Send message')).toBeEnabled()
  await user.click(button('Preview scene.webp'))
  await user.click(button('Enlarge image'))
  expect(button('Understand image')).toHaveAttribute('aria-pressed', 'true')
  await user.click(button('Fit image'))
  await user.click(button('Close preview'))
  await user.click(button('Remove scene.webp'))
  expect(input()).toHaveAttribute('placeholder', 'What would you like to work on?')
  expect(bridge.askLlama).not.toHaveBeenCalled()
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

test.each([
  ['missing', /Choose another local model/],
  ['unselected', /Select an installed model/],
] as const)('explains why Send is disabled for images and approved text when the model is %s', async (state, notice) => {
  const { user, bridge, choose, remount, models, load } = await setup()
  models.shift()
  if (state === 'unselected') remount()
  else await act(async () => { window.dispatchEvent(new Event('local-model-library-changed')) })
  await user.type(input(), 'Check the label')
  await user.upload(picker(), scene())
  await screen.findByText('scene.webp')
  expect(input()).toHaveAccessibleDescription(notice)
  expect(button('Send message')).toBeDisabled()
  await approvePrint(user, 'Parcel 53')
  expect(input()).toHaveAccessibleDescription(notice)
  expect(button('Send message')).toBeDisabled()
  await choose('Uncensored', qwen)
  expect(input()).toHaveValue('Check the label')
  expect(button('Send message')).toBeEnabled()
  await user.click(button('Preview scene.webp'))
  expect(screen.getByRole('textbox', { name: 'Printed text' })).toHaveValue('Parcel 53')
  expect(load).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
})

test('an unsupported model keeps the draft until the user selects a vision model or removes the image', async () => {
  const { user, bridge, choose, load } = await setup()
  await choose('Local', custom)
  await user.upload(picker(), scene())
  await screen.findByText('scene.webp')
  await user.type(input(), 'Describe this{Enter}')
  expect(input()).toHaveAccessibleDescription(/Understand image.*cannot read images.*model with vision.*remove the images/)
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
