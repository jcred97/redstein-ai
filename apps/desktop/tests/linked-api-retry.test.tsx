import { act, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

async function openLinkedApiChat() {
  const desktop = setupDesktop()
  desktop.chats.set('mixed', {
    id: 'mixed', title: 'Mixed chat', accountKey: 'account-a', connection: 'openai-api', mode: 'chat',
    exchanges: [
      { id: 'first', connection: 'chatgpt', question: 'Remember blue', reply: 'OK', model: 'gpt-6.2-sol' },
      { id: 'second', connection: 'openai-api', question: 'Which color?', reply: '', model: 'gpt-6.2-sol' },
    ],
  })
  desktop.remount()
  await desktop.user.click(await screen.findByRole('button', { name: 'Mixed chat' }))
  await screen.findByRole('button', { name: 'Retry' })
  return { ...desktop, input: screen.getByRole('textbox', { name: 'Message Redstein' }) }
}

test.each([false, true])('a linked API turn can retry after Stop without losing a separate draft, visible text %s', async visible => {
  const { user, bridge, requests, input, emit, finish, chats } = await openLinkedApiChat()
  await user.type(input, 'Separate draft')
  expect(screen.queryByRole('button', { name: /Edit message|Regenerate reply/ })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(requests).toHaveLength(1))
  if (visible) {
    act(() => emit(0, 'Unfinished'))
    await screen.findByText('Unfinished')
  }
  await user.click(screen.getByRole('button', { name: 'Stop response' }))
  if (visible) expect(screen.getByText('Stopped')).toBeVisible()
  await user.click(await screen.findByRole('button', { name: 'Retry' }))
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(screen.queryByText('Unfinished')).toBeNull()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  for (const call of bridge.askRedstein.mock.calls) {
    expect(call).toEqual(['Which color?', 'mixed', 'second', 'gpt-6.2-sol', expect.anything(), 'account-a'])
  }
  await act(async () => finish(1, 'Blue'))
  expect(await screen.findByText('Blue')).toBeVisible()
  expect(input).toHaveValue('Separate draft')
  expect(chats.get('mixed')?.exchanges).toHaveLength(2)
  expect(bridge.desktopChats.save.mock.calls.at(-1)?.[7]).toMatchObject({ accountKey: 'account-a' })
})

test('a linked API retry saves only the completed reply with its original turn and account', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  try {
    const { user, bridge, requests, input, emit, fail, finish } = await openLinkedApiChat()
    await user.type(input, 'Separate draft')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    act(() => emit(0, 'Blue and'))
    await act(async () => { vi.advanceTimersByTime(3000) })
    expect(screen.getByText('Blue and')).toBeVisible()
    expect(bridge.desktopChats.save).not.toHaveBeenCalled()
    await act(async () => fail(0, 'Interrupted'))
    expect(screen.queryByText('Blue and')).toBeNull()
    expect(input).toHaveValue('Separate draft')
    expect(bridge.desktopChats.save).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(requests[1].id).toBe('second')
    await act(async () => finish(1, 'Blue'))
    expect(bridge.desktopChats.save).toHaveBeenCalledExactlyOnceWith(
      'mixed', 'second', 'Which color?', 'Blue', 'gpt-6.2-sol', undefined, undefined,
      { connection: 'openai-api', accountKey: 'account-a', effort: requests[1].effort },
    )
    expect(input).toHaveValue('Separate draft')
  } finally {
    vi.useRealTimers()
  }
})

test('retrying a linked API draft with a different model explains how to recover', async () => {
  const { user, bridge, requests, input, fail } = await openLinkedApiChat()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  await act(async () => fail(0, 'Interrupted'))
  await user.click(screen.getByRole('button', { name: /current model GPT-6.2 Sol/ }))
  await user.click(await screen.findByRole('button', { name: 'GPT-6.2 Astra' }))
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  expect(screen.getByRole('alert')).toHaveTextContent('Select GPT-6.2 Sol in API to retry this message.')
  expect(screen.getByRole('alert')).toHaveTextContent('change the text and send it as a new message')
  expect(input).toHaveValue('Which color?')
  expect(requests).toHaveLength(1)
  expect(bridge.desktopChats.branch).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: /current model GPT-6.2 Astra/ }))
  await user.click(await screen.findByRole('button', { name: 'GPT-6.2 Sol' }))
  expect(screen.queryByText(/in API to retry/)).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1].id).toBe('second')
})
