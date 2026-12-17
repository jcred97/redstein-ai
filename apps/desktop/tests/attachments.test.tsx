import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { addFiles } from '../src/chat/attachments/attachmentFiles'
import { setupDesktop } from './desktop'

const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
const picker = () => screen.getByLabelText('Choose attachments')
const button = (name: string) => screen.getByRole('button', { name })
const notes = () => new File(['Résumé <b>draft</b>'], 'notes.md')

test('choose multiple files, inspect local text and document details, and remove them', async () => {
  const { user } = setupDesktop()
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  expect(button('Attach files')).toBeEnabled()
  expect(picker()).toHaveAttribute('multiple')
  await user.upload(picker(), [notes(), new File(['%PDF-'], 'report.pdf')])
  await screen.findByText('notes.md')
  expect(screen.queryByText(/Add a message|Sending saves these files/)).toBeNull()
  expect(button('Attach files').title).toContain('OpenAI')
  expect(button('Send message')).toBeDisabled()
  await user.click(button('Preview notes.md'))
  expect(screen.getByRole('dialog')).toHaveTextContent('Résumé <b>draft</b>')
  await user.click(button('Close preview'))
  await user.click(button('Preview report.pdf'))
  expect(screen.getByRole('dialog')).toHaveTextContent('PDF · 5 B')
  await user.click(button('Close preview'))
  await user.type(composer(), 'Review')
  expect(button('Send message')).toBeEnabled()
  expect(screen.queryByText(/Sending saves these files/)).toBeNull()
  await user.click(button('Remove notes.md'))
  expect(screen.queryByText('notes.md')).toBeNull()
  await user.click(button('Remove report.pdf'))
  expect(screen.queryByText(/Sending saves these files/)).toBeNull()
  expect(composer()).toHaveValue('Review')
})

test('stores files with the initial question and keeps bytes out of checkpoints and follow-ups', async () => {
  const { user, bridge, requests, finish } = setupDesktop()
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  await user.upload(picker(), new File(['sample'], 'local.txt'))
  await screen.findByText('local.txt')
  const save = bridge.desktopChats.save
  expect(save).not.toHaveBeenCalled()
  expect(requests).toHaveLength(0)
  save.mockResolvedValueOnce({ title: 'Example', needs_title: false, attachments: [
    { name: 'local.txt', mime: 'text/plain', size: 6 },
  ] })
  await user.type(composer(), 'Example{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(save.mock.calls[0][5]).toEqual([{ name: 'local.txt', mime: 'text/plain', size: 6, data: btoa('sample') }])
  expect(requests[0].question).toBe('Example')
  expect(screen.queryByLabelText('Remove local.txt')).toBeNull()
  finish(0, 'OK')
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
  expect(screen.getByText('local.txt')).toBeVisible()
  await screen.findByRole('button', { name: 'Send message' })
  await user.type(composer(), 'Next{Enter}')
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(save.mock.calls.slice(1).every(call => call[5] === undefined)).toBe(true)
})

test('retry targets the saved files and leaves unrelated draft files alone', async () => {
  const { user, bridge, requests, fail } = setupDesktop()
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  await user.upload(picker(), notes())
  await screen.findByText('notes.md')
  bridge.desktopChats.save.mockResolvedValueOnce({ title: 'Example', needs_title: false,
    attachments: [{ name: 'notes.md', mime: 'text/markdown', size: notes().size }] })
  await user.type(composer(), 'Example{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  fail(0, 'Offline')
  await screen.findByText('Offline')
  expect(composer()).toHaveValue('')
  await user.upload(picker(), new File(['next'], 'next.txt'))
  await screen.findByText('next.txt')
  await user.type(composer(), 'Other question')
  await user.click(screen.getByTitle('Retry and resend files to OpenAI'))
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1].id).toBe(requests[0].id)
  expect(bridge.desktopChats.save).toHaveBeenCalledTimes(1)
  expect(composer()).toHaveValue('Other question')
  expect(button('Remove next.txt')).toBeVisible()
})

test('keeps files in the draft when the local server cannot save them', async () => {
  const { user, bridge, requests } = setupDesktop()
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  await user.upload(picker(), notes())
  await screen.findByText('notes.md')
  bridge.desktopChats.save.mockResolvedValueOnce({ error: 'Storage unavailable' })
  await user.type(composer(), 'Example{Enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent('Storage unavailable')
  expect(requests).toHaveLength(0)
  expect(composer()).toHaveValue('Example')
  expect(button('Remove notes.md')).toBeEnabled()
})

test('dropping unsupported files preserves previously dropped attachments', async () => {
  setupDesktop()
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  const dataTransfer = { files: [notes()], types: ['Files'], dropEffect: 'none' }
  fireEvent.dragOver(composer(), { dataTransfer })
  expect(dataTransfer.dropEffect).toBe('copy')
  fireEvent.drop(composer(), { dataTransfer })
  await screen.findByText('notes.md')
  fireEvent.drop(composer(), { dataTransfer: { files: [new File(['content'], 'other.exe')] } })
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose PNG')
  expect(button('Preview notes.md')).toBeEnabled()
})

test('pasting a screenshot creates a local thumbnail and releases both preview URLs', async () => {
  const { user } = setupDesktop()
  const revoke = vi.fn()
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn().mockReturnValueOnce('blob:thumbnail').mockReturnValueOnce('blob:preview')
    static revokeObjectURL = revoke
  })
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  const image = new File(['image'], 'clipboard', { type: 'image/png' })
  fireEvent.paste(composer(), { clipboardData: { files: [image] } })
  expect(await screen.findByRole('img', { name: 'Screenshot.png' })).toHaveAttribute('src', 'blob:thumbnail')
  await user.click(button('Preview Screenshot.png'))
  expect(within(screen.getByRole('dialog')).getByRole('img')).toHaveAttribute('src', 'blob:preview')
  await user.click(button('Close preview'))
  expect(revoke).toHaveBeenCalledWith('blob:preview')
  await user.click(button('Remove Screenshot.png'))
  expect(revoke).toHaveBeenCalledWith('blob:thumbnail')
})

test('sent photos appear inline and reopen by original attachment position alongside documents', async () => {
  const { user, bridge, requests, finish, remount } = setupDesktop()
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn().mockReturnValue('blob:photo')
    static revokeObjectURL = vi.fn()
  })
  const image = bridge.desktopChats.image
  image.mockResolvedValue({ mime: 'image/png', data: btoa('photo') })
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  await user.upload(picker(), [notes(), new File(['photo'], 'view.png', { type: 'image/png' })])
  await screen.findByText('view.png')
  await user.type(composer(), 'Describe it{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  finish(0, 'Done')
  await waitFor(() => expect(bridge.desktopChats.save).toHaveBeenCalledTimes(2))
  expect(await screen.findByRole('img', { name: 'view.png' })).toHaveAttribute('src', 'blob:photo')
  expect(screen.queryByText('view.png')).toBeNull()
  expect(screen.getByText('notes.md')).toBeVisible()
  image.mockClear()
  remount()
  await user.click(await screen.findByRole('button', { name: 'Describe it' }))
  expect(await screen.findByRole('img', { name: 'view.png' })).toBeVisible()
  expect(image).toHaveBeenCalledExactlyOnceWith(requests[0].chatId, requests[0].id, 1)
  expect(screen.getByText('notes.md')).toBeVisible()
  await user.click(button('Preview view.png'))
  const dialog = screen.getByRole('dialog', { name: 'Attachment preview' })
  expect(within(dialog).getByRole('img', { name: 'view.png' })).toBeVisible()
  await user.click(button('Close preview'))
  expect(requests).toHaveLength(1)
})

test('a missing saved image falls back to its filename', async () => {
  const { user, bridge, chats, remount } = setupDesktop()
  chats.set('saved', { id: 'saved', title: 'Earlier chat', exchanges: [
    { id: 'turn', question: 'Describe it', reply: 'Done', model: 'gpt-6.2-sol',
      attachments: [{ name: 'lost.jpg', mime: 'image/jpeg', size: 25 }] },
  ] })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Earlier chat' }))
  expect(await screen.findByText('lost.jpg')).toBeVisible()
  expect(bridge.desktopChats.image).toHaveBeenCalledWith('saved', 'turn', 0)
  expect(screen.queryByRole('img', { name: 'lost.jpg' })).toBeNull()
})

test('file count, bytes and Unicode character limits apply across selections', async () => {
  const previous = await addFiles([], [new File(['😀'.repeat(100_000)], 'words.txt')])
  await expect(addFiles(previous, [notes()])).rejects.toThrow('100,000')
  await expect(addFiles(previous, Array.from({ length: 4 }, notes))).rejects.toThrow('4 files')
  const large = new File([new Uint8Array(10 * 1024 * 1024)], 'large.pdf')
  await expect(addFiles(previous, [large])).rejects.toThrow('10 MB')
  await expect(addFiles([], [new File([], 'empty.txt')])).rejects.toThrow('empty')
  await expect(addFiles([], [new File([new Uint8Array([255])], 'bad.csv')])).rejects.toThrow('UTF-8')
})

test('an attachment without a prompt survives switching chats and stays in its own draft', async () => {
  const { user, chats, remount } = setupDesktop()
  chats.set('saved', { id: 'saved', title: 'Earlier chat', exchanges: [
    { id: 'turn', question: 'Earlier question', reply: 'Earlier answer', model: 'gpt-6.2-sol' },
  ] })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Earlier chat' }))
  await screen.findByText('Earlier question')
  await user.upload(picker(), notes())
  await screen.findByText('notes.md')
  await user.click(button('New chat'))
  expect(screen.queryByText('notes.md')).toBeNull()
  await user.click(button('Earlier chat'))
  expect(await screen.findByText('notes.md')).toBeVisible()
})
