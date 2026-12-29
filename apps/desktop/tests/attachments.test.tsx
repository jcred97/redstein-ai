import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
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
  const attach = button('Attach files')
  expect(screen.queryByRole('button', { name: 'Tools' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Draft in Canvas' })).toBeNull()
  expect(attach).toBeEnabled()
  const choose = vi.fn()
  picker().addEventListener('click', choose, { once: true })
  await user.click(attach)
  expect(choose).toHaveBeenCalledOnce()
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

async function setupAttachmentDraft(local = true) {
  const id = '4a6f1200-13c5-4051-b30b-d1db8d471e51'
  const entry = { id, name: 'Home model', category: 'standard', status: 'available' }
  vi.stubGlobal('localModelLibrary', {
    runtimeStatus: async () => ({ phase: 'ready', id }), list: async () => ({ models: [entry] }),
  })
  localStorage.setItem('chat.connection', local ? 'llama-cpp' : 'openai-api')
  localStorage.setItem('llama-cpp.chatModel', id)
  const desktop = setupDesktop()
  const label = (isLocal: boolean) => isLocal ? 'Home model' : 'GPT-6.2 Sol'
  await screen.findByRole('button', { name: 'Select model, current model ' + label(local) })

  async function switchTo(isLocal: boolean) {
    await desktop.user.click(screen.getByRole('button', { name: /Select model, current model/ }))
    const menu = within(screen.getByRole('group', { name: 'Select model' }))
    const providers = within(menu.getByRole('group', { name: 'AI providers' }))
    await desktop.user.click(providers.getByRole('button', { name: isLocal ? 'Local' : 'ChatGPT' }))
    await desktop.user.click(await menu.findByRole('button', { name: label(isLocal) }))
    await screen.findByRole('button', { name: 'Select model, current model ' + label(isLocal) })
  }

  return { ...desktop, switchTo }
}

test('local Ask picks, pastes, drops and previews text files without sending a draft', async () => {
  const { user, bridge } = await setupAttachmentDraft()
  expect(picker()).toHaveAttribute('accept', '.txt,.md,.csv,.json,.pdf,.docx,.xlsx,.png,.jpg,.jpeg,.webp')
  expect(button('Attach files')).toBeEnabled()
  await user.upload(picker(), notes())
  await user.click(await screen.findByRole('button', { name: 'Preview notes.md' }))
  expect(screen.getByRole('dialog')).toHaveTextContent('Résumé <b>draft</b>')
  await user.click(button('Close preview'))
  fireEvent.paste(composer(), { clipboardData: { files: [new File(['sample'], 'note.TXT')] } })
  await screen.findByText('note.TXT')
  bridge.previewLocalSheet.mockResolvedValue({ text: 'Local total: 3', total: '3' })
  fireEvent.drop(composer(), { dataTransfer: { files: [new File(['{}'], 'data.json'), new File(['1,2'], 'rows.csv')] } })
  const range = await screen.findByRole('textbox', { name: 'Range' })
  await user.type(range, 'A1:B1')
  await waitFor(() => expect(button('Attach range')).toBeEnabled())
  await user.click(button('Attach range'))
  await screen.findByText('rows.csv')
  expect(button('Preview data.json')).toBeEnabled()
  expect(button('Send message')).toBeDisabled()
  expect(composer()).toHaveAccessibleDescription(/local model receives file names, text file contents, and selected spreadsheet ranges for one message/)
  expect(composer()).not.toHaveAccessibleDescription(/OpenAI/)
  await user.type(composer(), 'Compare')
  expect(button('Send message')).toBeEnabled()
  await user.click(button('Remove rows.csv'))
  expect(composer()).not.toHaveAccessibleDescription(/spreadsheet ranges/)
  fireEvent.paste(composer(), { clipboardData: { files: [new File(['bytes'], 'image.png', { type: 'image/png' })] } })
  expect(await screen.findByRole('alert')).toHaveTextContent('image.png')
  expect(screen.queryByRole('button', { name: 'Preview image.png' })).toBeNull()
  expect(button('Remove notes.md')).toBeEnabled()
  expect(composer()).toHaveValue('Compare')
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
})

test('cancelling a range keeps the old draft and discards the new batch, including earlier selections', async () => {
  const { user, bridge } = await setupAttachmentDraft()
  await user.type(composer(), 'Check')
  await user.upload(picker(), notes())
  await screen.findByText('notes.md')
  bridge.previewLocalSheet.mockResolvedValue({ text: 'Local total: 3', total: '3' })
  await user.upload(picker(), [new File(['1,2'], 'start.csv'), new File(['4,5'], 'end.csv')])
  await user.type(await screen.findByRole('textbox', { name: 'Range' }), 'A1:B1')
  await waitFor(() => expect(button('Attach range')).toBeEnabled())
  await user.click(button('Attach range'))
  await screen.findByText('end.csv')
  expect(button('Attach range')).toBeDisabled()
  expect(button('Send message')).toBeDisabled()
  await user.click(button('Cancel'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.queryByText('start.csv')).toBeNull()
  expect(screen.queryByText('end.csv')).toBeNull()
  expect(button('Preview notes.md')).toBeEnabled()
  expect(composer()).toHaveValue('Check')
  expect(button('Send message')).toBeEnabled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('an API send requires reselecting the CSV after removing the local range', async () => {
  const { user, bridge, switchTo } = await setupAttachmentDraft()
  const contents = 'label,cost\nprivate,15.25\nother,4.75'
  const file = new File([contents], 'totals.csv')
  bridge.previewLocalSheet.mockResolvedValue({ text: 'Local total: 20.00', total: '20.00' })
  await user.type(composer(), 'Check')
  await user.upload(picker(), file)
  await user.type(await screen.findByRole('textbox', { name: 'Range' }), 'B2:B3')
  await waitFor(() => expect(button('Attach range')).toBeEnabled())
  await user.click(button('Attach range'))
  await screen.findByText('totals.csv')
  expect(composer()).toHaveAccessibleDescription(/file names and selected spreadsheet ranges/)
  await switchTo(false)
  expect(button('Send message')).toBeDisabled()
  fireEvent.submit(composer().closest('form')!)
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  await user.click(button('Remove totals.csv'))
  expect(picker().getAttribute('accept')).not.toContain('.xlsx')
  await user.upload(picker(), file)
  await screen.findByText('totals.csv')
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.click(button('Send message'))
  await waitFor(() => expect(bridge.askRedstein).toHaveBeenCalledOnce())
  expect(bridge.desktopChats.save.mock.calls[0][5]).toEqual([{
    name: file.name, mime: 'text/csv', size: file.size, data: btoa(contents),
  }])
})

test('a local document is previewed as text and cannot follow a draft to the API', async () => {
  const { user, bridge, switchTo } = await setupAttachmentDraft()
  const { strToU8, zipSync } = await import('fflate')
  const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:body><w:p><w:r><w:t>Delivery at 14:30</w:t></w:r></w:p></w:body></w:document>'
  const data = new Uint8Array(zipSync({ 'word/document.xml': strToU8(xml) }))
  const file = new File([data], 'Delivery.DOCX')
  await user.type(composer(), 'Read this')
  fireEvent.drop(composer(), { dataTransfer: { files: [file] } })
  await user.click(await screen.findByRole('button', { name: 'Preview Delivery.DOCX' }))
  const preview = screen.getByRole('dialog')
  expect(preview).toHaveTextContent('Body text only')
  expect(preview.querySelector('pre')?.textContent).toBe('[DOCX body]\nDelivery at 14:30')
  await user.click(button('Close preview'))
  expect(composer()).toHaveAccessibleDescription(/local model for one message/)
  await switchTo(false)
  expect(button('Send message')).toBeDisabled()
  fireEvent.submit(composer().closest('form')!)
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  await user.click(button('Remove Delivery.DOCX'))
  await user.upload(picker(), file)
  await user.click(await screen.findByRole('button', { name: 'Preview Delivery.DOCX' }))
  expect(screen.getByRole('dialog')).toHaveTextContent('Content preview is unavailable')
  await user.click(button('Close preview'))
  await user.click(button('Send message'))
  await waitFor(() => expect(bridge.askRedstein).toHaveBeenCalledOnce())
  expect(bridge.desktopChats.save.mock.calls[0][5]).toEqual([{
    name: file.name, size: file.size, mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    data: btoa(String.fromCharCode(...data)),
  }])
})

test('an unreadable document names the failed file and preserves the previous draft without a partial selection', async () => {
  const { user, bridge } = await setupAttachmentDraft()
  await user.type(composer(), 'Read this')
  await user.upload(picker(), notes())
  await screen.findByText('notes.md')
  fireEvent.paste(composer(), { clipboardData: { files: [
    new File(['draft'], 'addition.txt'), new File(['broken'], 'report.docx'),
  ] } })
  expect(await screen.findByRole('alert')).toHaveTextContent('report.docx')
  expect(composer()).toHaveValue('Read this')
  expect(button('Preview notes.md')).toBeEnabled()
  expect(screen.queryByText('addition.txt')).toBeNull()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
})

test.each([true, false])('files can only be sent to their original destination, initially local=%s', async local => {
  const { user, bridge, switchTo } = await setupAttachmentDraft(local)
  await user.type(composer(), 'Compare')
  await user.upload(picker(), notes())
  await screen.findByText('notes.md')
  await switchTo(!local)
  expect(screen.getByText(/selected for a different connection/)).toBeVisible()
  expect(composer()).not.toHaveAccessibleDescription(/shares them with OpenAI/)
  expect(button('Attach files')).toBeDisabled()
  expect(button('Send message')).toBeDisabled()
  await user.type(composer(), '{Enter}')
  fireEvent.submit(composer().closest('form')!)
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await switchTo(local)
  await waitFor(() => expect(button('Send message')).toBeEnabled())
  expect(button('Remove notes.md')).toBeEnabled()
  await switchTo(!local)
  await user.click(button('Remove notes.md'))
  expect(screen.queryByText(/selected for a different connection/)).toBeNull()
  expect(button('Attach files')).toBeEnabled()
  expect(composer()).toHaveValue('Compare')
})

test.each(['switch to Local', 'switch to API', 'remove', 'navigate'])('a stale file read cannot update a draft after %s', async action => {
  const { user, switchTo, bridge } = await setupAttachmentDraft(action !== 'switch to Local')
  if (action === 'remove') {
    await user.upload(picker(), notes())
    await screen.findByText('notes.md')
  }
  await user.type(composer(), 'Review')
  let finish!: () => void
  const reads: string[] = []
  vi.stubGlobal('FileReader', class extends FileReader {
    readAsDataURL(file: File) {
      reads.push(file.name)
      finish = () => {
        Object.defineProperty(this, 'result', { value: 'data:text/plain;base64,' + btoa('sample') })
        this.dispatchEvent(new ProgressEvent('load'))
      }
    }
  })
  fireEvent.drop(composer(), { dataTransfer: { files: [
    new File(['sample'], 'late.txt'), new File(['more'], 'next.txt'),
  ] } })
  expect(screen.getByText('Reading files…')).toBeVisible()
  expect(button('Send message')).toBeDisabled()
  if (action === 'switch to Local') await switchTo(true)
  if (action === 'switch to API') await switchTo(false)
  if (action === 'remove') await user.click(button('Remove notes.md'))
  if (action === 'navigate') await user.click(button('New chat'))
  await act(async () => finish())
  expect(reads).toEqual(['late.txt'])
  if (action === 'navigate') await user.click(button('Draft · Review'))
  expect(screen.queryByText('Reading files…')).toBeNull()
  expect(screen.queryByText('late.txt')).toBeNull()
  expect(screen.queryByText('notes.md')).toBeNull()
  expect(composer()).toHaveValue('Review')
  expect(button('Attach files')).toBeEnabled()
  if (action === 'switch to API') {
    await user.click(button('Send message'))
    await waitFor(() => expect(bridge.askRedstein).toHaveBeenCalledOnce())
    expect(bridge.desktopChats.save.mock.calls[0][5]).toBeUndefined()
    expect(bridge.askLlama).not.toHaveBeenCalled()
  }
})

test('local file validation enforces UTF-8 content and aggregate limits across selections', async () => {
  const previous = await addFiles([], [new File(['😀'.repeat(100_000)], 'words.txt')], 'local')
  await expect(addFiles(previous, [notes()], 'local')).rejects.toThrow('100,000')
  await expect(addFiles(previous, Array.from({ length: 4 }, notes), 'local')).rejects.toThrow('4 files')
  const large = new File([new Uint8Array(10 * 1024 * 1024)], 'large.txt')
  await expect(addFiles(previous, [large], 'local')).rejects.toThrow('10 MiB')
  await expect(addFiles([], [new File(['x'], 'image.gif')], 'local')).rejects.toThrow('PNG, JPEG, WebP')
  await expect(addFiles([], [new File(['x'], 'dir\\note.txt')], 'local')).rejects.toThrow('file name')
  await expect(addFiles([], [new File(['x'], 'bad\nname.md')], 'local')).rejects.toThrow('file name')
  await expect(addFiles([], [new File(['\ufeff \n'], 'empty.csv')], 'local')).rejects.toThrow('no values')
  await expect(addFiles([], [new File(['A\0B'], 'binary.json')], 'local')).rejects.toThrow('NUL')
  await expect(addFiles([], [new File([new Uint8Array([255])], 'bad.csv')], 'local')).rejects.toThrow('UTF-8')
})
