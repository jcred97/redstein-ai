import { act, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { setupDesktop } from './desktop'

async function startReply() {
  const desktop = setupDesktop()
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  await desktop.user.type(input, 'Check my plan{Enter}')
  await waitFor(() => expect(desktop.requests).toHaveLength(1))
  return { ...desktop, input }
}

test('Shift+Enter adds a line and only web citations open through the desktop bridge', async () => {
  const { user, requests, finish, bridge } = setupDesktop()
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(input, 'First{Shift>}{Enter}{/Shift}Second')
  expect(input).toHaveValue('First\nSecond')
  expect(requests).toHaveLength(0)
  await user.keyboard('{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0].question).toBe('First\nSecond')
  await act(async () => finish(0, '[Source](https://example.org/) [Local](file:///private)'))
  await waitFor(() => expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'false'))
  expect(screen.getAllByRole('link')).toHaveLength(1)
  await user.click(screen.getByRole('link', { name: 'Source' }))
  expect(bridge.openChatSource).toHaveBeenCalledWith('https://example.org/')
})

test('retry reuses the unanswered turn while an intentional repeat creates another turn', async () => {
  const { user, input, requests, fail, finish, chats } = await startReply()
  await act(async () => fail(0, 'Connection interrupted'))
  expect(screen.getByRole('alert')).toHaveTextContent('Connection interrupted')
  expect(input).toHaveValue('Check my plan')
  await user.type(input, '{Enter}')
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1].id).toBe(requests[0].id)
  await act(async () => finish(1, 'Looks good'))
  await screen.findByText('Looks good')
  expect(screen.getAllByLabelText('Your message')).toHaveLength(1)
  const chat = chats.get(requests[0].chatId)!
  expect(chat.exchanges).toHaveLength(1)
  await user.type(input, 'Check my plan{Enter}')
  await waitFor(() => expect(requests).toHaveLength(3))
  expect(requests[2].id).not.toBe(requests[0].id)
  expect(chat.exchanges).toHaveLength(2)
})

test('streamed text appears before completion and the final reply is saved once per turn', async () => {
  const { emit, finish, requests, chats } = await startReply()
  act(() => emit(0, 'First'))
  await screen.findByText('First')
  expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'true')
  act(() => emit(0, ' part'))
  await screen.findByText('First part')
  await act(async () => finish(0, 'First part and last'))
  await waitFor(() => expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'false'))
  expect(screen.getByText('First part and last')).toBeVisible()
  expect(chats.get(requests[0].chatId)?.exchanges).toEqual([
    expect.objectContaining({ id: requests[0].id, reply: 'First part and last' }),
  ])
})

test('the final reply waits for an outstanding partial save', async () => {
  const { bridge, emit, finish, requests, chats } = await startReply()
  const save = bridge.desktopChats.save
  let release!: () => void
  const checkpoint = new Promise<void>(resolve => { release = resolve })
  save.mockImplementationOnce(async () => {
    await checkpoint
    return { title: 'Check my plan', needs_title: false }
  })
  act(() => emit(0, 'Part'))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2), { timeout: 3000 })
  expect(save.mock.calls[1][3]).toBe('Part')
  await act(async () => finish(0, 'Part two'))
  await screen.findByText('Part two')
  expect(save).toHaveBeenCalledTimes(2)
  await act(async () => release())
  expect(save).toHaveBeenCalledTimes(3)
  expect(chats.get(requests[0].chatId)?.exchanges[0].reply).toBe('Part two')
})

test('Stop keeps the visible partial answer and ignores late chunks', async () => {
  const { emit, user, bridge, requests, chats } = await startReply()
  act(() => emit(0, 'Partial'))
  await screen.findByText('Partial')
  await user.click(screen.getByRole('button', { name: 'Stop response' }))
  expect(bridge.stopRedstein).toHaveBeenCalledWith(requests[0].id)
  act(() => emit(0, ' late'))
  expect(screen.getByLabelText('Redstein’s reply')).toHaveTextContent(/^Partial$/)
  expect(chats.get(requests[0].chatId)?.exchanges[0].reply).toBe('Partial')
  expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'false')
})
