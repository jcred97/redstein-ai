import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { ExportChatDialog } from '../src/chat/history/ExportChatDialog'
import { exportChat } from '../src/chat/history/exportChat'
import { setupDesktop } from './desktop'

vi.mock('../src/chat/history/exportChat', () => ({ exportChat: vi.fn() }))

const chat = { id: 'trip', title: 'Weekend plans' }
const reply = { id: 'first', question: 'Where?', reply: 'Cebu', model: 'gpt-6.2-sol' }
const button = (name: string) => screen.getByRole('button', { name })

async function setup() {
  vi.mocked(exportChat).mockReset().mockResolvedValue(undefined)
  const desktop = setupDesktop()
  desktop.chats.set(chat.id, { ...chat, exchanges: [reply] })
  desktop.remount()
  await screen.findByRole('button', { name: chat.title })
  return desktop
}

test('exporting from Recents keeps the draft and prevents duplicate downloads', async () => {
  const { user, requests } = await setup()
  const draft = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(draft, 'Stay here')
  const list = within(screen.getByRole('list'))
  await user.click(list.getByRole('button', { name: 'More options for Weekend plans' }))
  await user.click(list.getByRole('button', { name: 'Export chat' }))
  let finish!: () => void
  vi.mocked(exportChat).mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve }))
  await user.click(button('Word .docx'))
  expect(exportChat).toHaveBeenCalledWith({ chat: expect.objectContaining(chat) }, 'docx', expect.any(AbortSignal))
  expect(button('PDF .pdf')).toBeDisabled()
  const dialog = screen.getByRole('dialog', { name: 'Export chat' })
  const cancel = new Event('cancel', { cancelable: true })
  fireEvent(dialog, cancel)
  expect(cancel.defaultPrevented).toBe(true)
  expect(dialog).toBeVisible()
  await act(async () => finish())
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(draft).toHaveValue('Stay here')
  expect(requests).toHaveLength(0)
})

test('the chat title menu allows canceling or retrying failed exports', async () => {
  const { user } = await setup()
  await user.click(button(chat.title))
  const header = within(screen.getByRole('main'))
  await user.click(header.getByRole('button', { name: 'More options for Weekend plans' }))
  await user.click(header.getByRole('button', { name: 'Export chat' }))
  vi.mocked(exportChat).mockRejectedValueOnce(new Error('Could not save file.'))
  await user.click(button('PDF .pdf'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not save file.')
  expect(exportChat).toHaveBeenCalledWith({ chat: expect.objectContaining(chat) }, 'pdf', expect.any(AbortSignal))
  expect(button('PDF .pdf')).toBeEnabled()
  await user.click(button('Cancel'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(exportChat).toHaveBeenCalledTimes(1)
})

test('the reply download action exports a single reply', async () => {
  const { user } = await setup()
  await user.click(button(chat.title))
  await user.click(await screen.findByRole('button', { name: 'Export reply' }))
  await user.click(button('Markdown .md'))
  expect(exportChat).toHaveBeenCalledWith({ reply }, 'md', expect.any(AbortSignal))
})

test('leaving a workspace cancels a pending download without closing the next dialog', async () => {
  const onClose = vi.fn()
  let finish!: () => void
  vi.mocked(exportChat).mockReset().mockReturnValueOnce(new Promise<void>(resolve => { finish = resolve }))
  const { unmount } = render(<ExportChatDialog target={{ reply, workspace: 'coding' }} onClose={onClose} />)
  fireEvent.click(button('Markdown .md'))
  const signal = vi.mocked(exportChat).mock.calls[0][2]
  expect(signal?.aborted).toBe(false)
  unmount()
  expect(signal?.aborted).toBe(true)
  await act(async () => finish())
  expect(onClose).not.toHaveBeenCalled()
})
