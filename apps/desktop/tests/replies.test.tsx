import { act, render, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { AssistantReply } from '../src/chat/transcript/AssistantReply'
import { setupDesktop } from './desktop'

function closeBlocked() {
  const event = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(event)
  return event.defaultPrevented
}

async function startReply() {
  const desktop = setupDesktop()
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  await desktop.user.type(input, 'Check my plan{Enter}')
  await waitFor(() => expect(desktop.requests).toHaveLength(1))
  return { ...desktop, input }
}

test('reply activity tracks elapsed time and exposes only reported work', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  try {
    const { user, emitStatus, emit, finish } = await startReply()
    const working = screen.getByRole('button', { name: /Working…/ })
    expect(working).toHaveAttribute('aria-expanded', 'false')
    await user.click(working)
    expect(working).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByText('Request started')).toBeVisible()
    expect(screen.queryByText('Searching the web')).toBeNull()
    await user.click(working)

    act(() => emitStatus(0, 'compacting'))
    expect(screen.getByRole('button', { name: /Compacting conversation…/ })).toBeVisible()
    act(() => emitStatus(0, 'searching'))
    act(() => { vi.advanceTimersByTime(2000) })
    expect(screen.getByRole('button', { name: /Searching the web…/ })).toHaveTextContent('2s')
    act(() => emit(0, 'Hi'))
    act(() => { vi.advanceTimersByTime(50) })
    expect(screen.getByRole('button', { name: /Writing reply…/ })).toBeVisible()
    expect(screen.getByLabelText('Redstein’s reply')).toHaveTextContent(/^Hi$/)

    await act(async () => finish(0, 'Hi'))
    await act(async () => { vi.advanceTimersByTime(3000) })
    await user.click(screen.getByRole('button', { name: /Worked for 2s/ }))
    for (const event of ['Request started', 'Compacting conversation', 'Searching the web', 'Writing reply', 'Reply received']) {
      expect(screen.getByText(event)).toBeVisible()
    }
  } finally {
    vi.useRealTimers()
  }
})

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

test('reopening a saved reply renders Markdown options as a table with headers and cells', async () => {
  const { user, chats, remount } = setupDesktop()
  const reply = 'Available options\n\n| Plan | Price |\n| --- | ---: |\n| Basic | ₱100 |'
  chats.set('plans', {
    id: 'plans', title: 'Compare plans',
    exchanges: [{ id: 'first', question: 'Compare plans', reply, model: 'gpt-6.2-sol' }],
  })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Compare plans' }))
  const table = within(await screen.findByRole('table'))
  expect(screen.queryByRole('button', { name: /Worked for/ })).toBeNull()
  expect(table.getByRole('columnheader', { name: 'Plan' })).toBeInTheDocument()
  expect(table.getByRole('columnheader', { name: 'Price' })).toBeInTheDocument()
  expect(table.getByRole('cell', { name: 'Basic' })).toBeInTheDocument()
  expect(table.getByRole('cell', { name: '₱100' })).toBeInTheDocument()
})

test('reply formatting keeps tasks read-only and pipe tables literal inside code fences', () => {
  const text = [
    '- [x] ~~Review~~', '- [ ] Publish', '',
    '```', '| A | B |', '| --- | --- |', '| 1 | 2 |', '```',
  ].join('\n')
  render(<AssistantReply assistantName="Redstein" text={text} onOpenSource={() => {}} />)
  expect(screen.getByText('Review', { selector: 'del' })).toBeInTheDocument()
  const [done, pending] = screen.getAllByRole('checkbox')
  expect(done).toBeChecked()
  expect(done).toBeDisabled()
  expect(pending).not.toBeChecked()
  expect(pending).toBeDisabled()
  expect(screen.queryByRole('table')).toBeNull()
  expect(screen.getByRole('code')).toHaveTextContent('| A | B | | --- | --- | | 1 | 2 |')
})

test('reply tables keep raw HTML, remote images and unsafe links inactive', () => {
  const text = [
    '| Content |', '| --- |', '| <button>Click</button> |',
    '| ![Preview](https://example.org/image.png) |', '| [Local](file:///private) |',
  ].join('\n')
  render(<AssistantReply assistantName="Redstein" text={text} onOpenSource={() => {}} />)
  const table = within(screen.getByRole('table'))
  expect(table.queryByRole('button')).toBeNull()
  expect(table.queryByRole('img')).toBeNull()
  expect(table.queryByRole('link')).toBeNull()
  expect(table.getByText('Preview')).toBeInTheDocument()
  expect(table.getByText('Local')).toBeInTheDocument()
})

test('retry reuses the unanswered turn while an intentional repeat creates another turn', async () => {
  const { user, input, requests, fail, finish, chats, emitStatus } = await startReply()
  act(() => emitStatus(0, 'searching'))
  await act(async () => fail(0, 'Connection interrupted'))
  expect(screen.queryByRole('button', { name: /Searching the web…|Worked for/ })).toBeNull()
  expect(screen.getByRole('alert')).toHaveTextContent('Connection interrupted')
  expect(input).toHaveValue('Check my plan')
  await user.type(input, '{Enter}')
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1].id).toBe(requests[0].id)
  await user.click(screen.getByRole('button', { name: /Working…/ }))
  expect(screen.queryByText('Searching the web')).toBeNull()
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

test('changing models after the first save failed sends the restored question in the original chat', async () => {
  const { user, bridge, requests, chats } = setupDesktop()
  const { save, branch } = bridge.desktopChats
  save.mockResolvedValueOnce({ error: 'Storage unavailable' })
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(input, 'Check my plan{Enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent('Storage unavailable')
  expect(input).toHaveValue('Check my plan')
  expect(requests).toHaveLength(0)
  expect(chats.size).toBe(0)

  await user.click(screen.getByRole('button', { name: /^Select model/ }))
  await user.click(screen.getByRole('button', { name: 'GPT-6 Luna' }))
  await user.type(input, '{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(branch).not.toHaveBeenCalled()
  expect(requests[0]).toMatchObject({ chatId: save.mock.calls[0][0], question: 'Check my plan', model: 'gpt-6-luna' })
  expect(chats.get(requests[0].chatId)?.exchanges).toHaveLength(1)
})

test('changing the restored question and model sends a new turn in the original chat', async () => {
  const { user, input, fail, bridge, requests, chats } = await startReply()
  await act(async () => fail(0, 'Connection interrupted'))
  await user.click(screen.getByRole('button', { name: /^Select model/ }))
  await user.click(screen.getByRole('button', { name: 'GPT-6 Luna' }))
  await user.type(input, ' for Friday{Enter}')
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(bridge.desktopChats.branch).not.toHaveBeenCalled()
  expect(requests[1]).toMatchObject({ chatId: requests[0].chatId, question: 'Check my plan for Friday', model: 'gpt-6-luna' })
  expect(chats.get(requests[0].chatId)?.exchanges).toMatchObject([
    { id: requests[0].id, question: 'Check my plan', reply: '' },
    { id: requests[1].id, question: 'Check my plan for Friday' },
  ])
})

test('streamed text appears before completion and the final reply is saved once per turn', async () => {
  const { emit, finish, requests, chats, bridge } = await startReply()
  act(() => emit(0, 'First'))
  await screen.findByText('First')
  expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'true')
  act(() => emit(0, ' part'))
  await screen.findByText('First part')
  bridge.desktopChats.save.mockClear()
  await act(async () => finish(0, 'First part and last'))
  await waitFor(() => expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'false'))
  expect(bridge.desktopChats.save).toHaveBeenCalledTimes(1)
  expect(screen.getByText('First part and last')).toBeVisible()
  expect(bridge.desktopChats.save.mock.calls[0][7]).toEqual({ connection: 'openai-api', effort: 'medium' })
  expect(chats.get(requests[0].chatId)?.exchanges).toEqual([
    expect.objectContaining({ id: requests[0].id, reply: 'First part and last' }),
  ])
})

test('reopening mid-animation restores the entire reply without later partial saves', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  try {
    const { bridge, finish, remount, user } = await startReply()
    const reply = 'A'.repeat(1000)
    await act(async () => finish(0, reply))
    expect(bridge.desktopChats.save.mock.calls[1][3]).toBe(reply)
    await act(async () => { vi.advanceTimersByTime(1800) })
    expect(screen.getByLabelText('Redstein’s reply').textContent).toBe(reply.slice(0, 300))
    expect(bridge.desktopChats.save).toHaveBeenCalledTimes(2)
    expect(closeBlocked()).toBe(false)

    remount()
    await user.click(await screen.findByRole('button', { name: 'Check my plan' }))
    expect(await screen.findByLabelText('Redstein’s reply')).toHaveTextContent(reply)
  } finally {
    vi.useRealTimers()
  }
})

test('skipping reveals the full reply and closing stays guarded until a failed save is retried successfully', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  try {
    const { bridge, finish, user, chats, requests } = await startReply()
    const save = bridge.desktopChats.save
    let release!: () => void
    const delay = new Promise<void>(resolve => { release = resolve })
    save.mockImplementationOnce(async () => {
      await delay
      return { error: 'Save failed' }
    })
    const reply = 'The entire answer'
    await act(async () => finish(0, reply))
    expect(closeBlocked()).toBe(true)
    await user.click(screen.getByRole('button', { name: 'Skip animation' }))
    expect(screen.getByLabelText('Redstein’s reply')).toHaveTextContent(reply)
    expect(bridge.stopRedstein).not.toHaveBeenCalled()
    expect(save).toHaveBeenCalledTimes(2)
    expect(closeBlocked()).toBe(true)

    await act(async () => release())
    expect(closeBlocked()).toBe(true)
    const retry = screen.getByRole('button', { name: 'Retry saving reply' })
    expect(retry.closest('form')).toBeNull()
    expect(screen.getByText('Save failed').closest('form')).toBeNull()
    await user.click(retry)
    expect(chats.get(requests[0].chatId)?.exchanges[0].reply).toBe(reply)
    expect(closeBlocked()).toBe(false)
    expect(save).toHaveBeenCalledTimes(3)
    expect(requests).toHaveLength(1)
  } finally {
    vi.useRealTimers()
  }
})

test('closing is guarded whenever visible streamed text is ahead of the last successful save', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  try {
    const { emit, bridge, chats, requests, remount, user } = await startReply()
    const turn = chats.get(requests[0].chatId)!.exchanges[0]
    expect(closeBlocked()).toBe(false)
    act(() => emit(0, 'Part'))
    act(() => { vi.advanceTimersByTime(100) })
    expect(screen.getByLabelText('Redstein’s reply')).toHaveTextContent(/^Part$/)
    expect(closeBlocked()).toBe(true)

    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(turn.reply).toBe('Part')
    expect(closeBlocked()).toBe(false)

    act(() => emit(0, ' two'))
    act(() => { vi.advanceTimersByTime(200) })
    expect(screen.getByLabelText('Redstein’s reply')).toHaveTextContent(/^Part two$/)
    expect(turn.reply).toBe('Part')
    expect(closeBlocked()).toBe(true)

    bridge.desktopChats.save.mockResolvedValueOnce({ error: 'Save failed' })
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(turn.reply).toBe('Part')
    expect(closeBlocked()).toBe(true)
    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(turn.reply).toBe('Part two')
    expect(closeBlocked()).toBe(false)

    remount()
    await user.click(await screen.findByRole('button', { name: 'Check my plan' }))
    expect(await screen.findByLabelText('Redstein’s reply')).toHaveTextContent(/^Part two$/)
  } finally {
    vi.useRealTimers()
  }
})

async function startDelayedCheckpoint() {
  const desktop = await startReply()
  const save = desktop.bridge.desktopChats.save
  let release!: () => void
  const checkpoint = new Promise<void>(resolve => { release = resolve })
  save.mockImplementationOnce(async () => {
    await checkpoint
    return { title: 'Check my plan', needs_title: false }
  })
  act(() => desktop.emit(0, 'Part'))
  return { ...desktop, save, release }
}

test('a delayed partial save cannot clear the close warning for newer visible text', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  try {
    const { save, emit, release } = await startDelayedCheckpoint()
    act(() => { vi.advanceTimersByTime(1600) })
    expect(save.mock.calls[1][3]).toBe('Part')
    expect(closeBlocked()).toBe(true)

    act(() => emit(0, ' two'))
    act(() => { vi.advanceTimersByTime(200) })
    expect(screen.getByLabelText('Redstein’s reply')).toHaveTextContent(/^Part two$/)
    await act(async () => release())
    expect(closeBlocked()).toBe(true)

    await act(async () => { vi.advanceTimersByTime(1500) })
    expect(save.mock.calls[2][3]).toBe('Part two')
    expect(closeBlocked()).toBe(false)
  } finally {
    vi.useRealTimers()
  }
})

test('closing is guarded while the final reply waits for an outstanding partial save', async () => {
  const { save, release, finish, requests, chats } = await startDelayedCheckpoint()
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2), { timeout: 3000 })
  expect(save.mock.calls[1][3]).toBe('Part')
  await act(async () => finish(0, 'Part two'))
  await screen.findByText('Part two')
  expect(save).toHaveBeenCalledTimes(2)
  expect(closeBlocked()).toBe(true)
  await act(async () => release())
  expect(save).toHaveBeenCalledTimes(3)
  expect(chats.get(requests[0].chatId)?.exchanges[0].reply).toBe('Part two')
  expect(closeBlocked()).toBe(false)
})

test('Stop keeps the visible partial answer and ignores late chunks', async () => {
  const { emit, user, bridge, requests, chats } = await startReply()
  let release!: () => void
  bridge.stopRedstein.mockReturnValueOnce(new Promise<void>(resolve => { release = resolve }))
  act(() => emit(0, 'Partial'))
  await screen.findByText('Partial')
  await user.click(screen.getByRole('button', { name: 'Stop response' }))
  expect(screen.queryByRole('button', { name: /Writing reply…|Worked for/ })).toBeNull()
  expect(bridge.stopRedstein).toHaveBeenCalledWith(requests[0].id)
  expect(closeBlocked()).toBe(true)
  act(() => emit(0, ' late'))
  await act(async () => release())
  expect(closeBlocked()).toBe(false)
  expect(screen.getByLabelText('Redstein’s reply')).toHaveTextContent(/^Partial$/)
  expect(chats.get(requests[0].chatId)?.exchanges[0].reply).toBe('Partial')
  expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'false')
})
