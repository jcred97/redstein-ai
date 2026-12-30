import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { AssistantReply } from '../src/chat/transcript/AssistantReply'
import { setupDesktop, simulateKeyChange } from './desktop'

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

test('Apex replies highlight syntax without changing indentation or code text', () => {
  const source = [
    'public class TriggerHandler {',
    '    // Check once',
    '    public Set<Id> records { get; set; }',
    '    public static Boolean shouldExecute() { return true; }',
    '}',
  ].join('\n')
  const text = ['```apex', source, '```'].join('\n')
  render(<AssistantReply assistantName="Redstein" text={text} onOpenSource={() => {}} />)
  const code = screen.getByRole('code')
  expect(code.textContent).toBe(source + '\n')
  expect(within(code).getByText('class')).toHaveClass('token', 'keyword')
  expect(within(code).getByText('Boolean')).toHaveClass('token', 'builtin')
  expect(within(code).getByText('set')).toHaveClass('token', 'keyword')
  expect(within(code).getByText('// Check once')).toHaveClass('token', 'comment')
  expect(within(code).getByText('shouldExecute')).toHaveClass('token', 'function')
  expect(within(code).getByText('true')).toHaveClass('token', 'boolean')
})

test.each([
  ['python', 'def greet(): pass'],
  ['js', 'const count = 42'],
  ['ts', 'let count: number = 42'],
  ['java', 'public class Example {}'],
  ['sql', 'SELECT Id FROM Account'],
  ['css', 'body { color: red; }'],
  ['html', '<button>Click & go</button>'],
])('reply code highlights %s and keeps markup literal', (language, source) => {
  const text = ['```' + language, source, '```'].join('\n')
  render(<AssistantReply assistantName="Redstein" text={text} onOpenSource={() => {}} />)
  const code = screen.getByRole('code')
  expect(code.querySelector('.token')).not.toBeNull()
  expect(code.textContent).toBe(source + '\n')
  expect(within(code).queryByRole('button')).toBeNull()
})

test('line numbers restart per block and align with blank lines and multiline syntax', () => {
  const source = '/* first\n   second */\n\n  const value = 1;'
  const plain = 'one\ntwo\n'
  const text = ['Inline `value`', '', '```js', source, '```', '', '```', plain, '```'].join('\n')
  render(<AssistantReply assistantName="Redstein" text={text} onOpenSource={() => {}} />)
  const [inline, highlighted, untagged] = screen.getAllByRole('code')
  expect(inline.querySelector('.markdown-line-number')).toBeNull()
  expect(highlighted.querySelector('.token.comment')?.textContent).toBe('/* first\n   second */')

  for (const [code, original] of [[highlighted, source], [untagged, plain]] as const) {
    const lines = original.split('\n')
    const markers = code.querySelectorAll('.markdown-line-number')
    expect(markers).toHaveLength(lines.length)
    expect(code.textContent).toBe(original + '\n')
    markers.forEach((marker, index) => {
      expect(marker).toHaveAttribute('data-line', String(index + 1))
      expect(marker).toHaveAttribute('aria-hidden', 'true')
      expect(marker).toBeEmptyDOMElement()
      const preceding = document.createRange()
      preceding.selectNodeContents(code)
      preceding.setEndBefore(marker)
      expect(preceding.toString()).toBe(lines.slice(0, index).map(line => line + '\n').join(''))
    })
  }
})

test('code headers label each block and copy only its original text with independent feedback', async () => {
  vi.useFakeTimers()
  userEvent.setup()
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined)
  try {
    const apex = 'public class Sample {\n    Boolean ready = true;\n}\n'
    const js = 'const value = 1;'
    const text = ['Inline `value`', '', '```apex', apex, '```', '', '```js', js, '```'].join('\n')
    render(<AssistantReply assistantName="Redstein" text={text} onOpenSource={() => {}} />)
    expect(screen.getByText('Apex')).toBeVisible()
    expect(screen.getByText('JavaScript')).toBeVisible()
    const buttons = screen.getAllByRole('button', { name: 'Copy code' })
    expect(buttons).toHaveLength(2)
    const [first, second] = buttons
    await act(async () => first.click())
    expect(write).toHaveBeenCalledExactlyOnceWith(apex)
    expect(first).toHaveTextContent('Copied')
    expect(second).toHaveTextContent(/^Copy$/)

    write.mockRejectedValueOnce(new Error('Denied'))
    await act(async () => second.click())
    expect(second).toHaveTextContent('Could not copy')
    expect(first).toHaveTextContent('Copied')
    expect(write).toHaveBeenNthCalledWith(2, js)
    act(() => { vi.advanceTimersByTime(2500) })
    for (const button of buttons) expect(button).toHaveTextContent(/^Copy$/)
    await act(async () => second.click())
    expect(write).toHaveBeenNthCalledWith(3, js)
    expect(second).toHaveTextContent('Copied')
  } finally {
    write.mockRestore()
    vi.useRealTimers()
  }
})

test('word wrap toggles independently per code block without changing displayed or copied text', async () => {
  const user = userEvent.setup()
  const source = `if (ready) {\n    const message = "${'x'.repeat(200)}";\n}`
  const text = ['Inline `ready`', '', '```js', source, '```', '', '```', 'plain text', '```'].join('\n')
  render(<AssistantReply assistantName="Redstein" text={text} onOpenSource={() => {}} />)
  const toggles = screen.getAllByRole('button', { name: 'Word wrap', pressed: false })
  expect(toggles).toHaveLength(2)
  const [first, second] = toggles
  const block = first.closest('.markdown-code-block')!
  expect(block).not.toHaveClass('is-wrapped')
  expect(block.querySelectorAll('.markdown-line-number')).toHaveLength(3)

  await user.click(first)
  expect(screen.getByRole('button', { name: 'Word wrap', pressed: true })).toBe(first)
  expect(second).toHaveAttribute('aria-pressed', 'false')
  expect(block).toHaveClass('is-wrapped')
  expect(block.querySelectorAll('.markdown-line-number')).toHaveLength(3)
  expect(second.closest('.markdown-code-block')).not.toHaveClass('is-wrapped')
  expect(block.querySelector('code')?.textContent).toBe(source + '\n')
  await user.click(screen.getAllByRole('button', { name: 'Copy code' })[0])
  expect(await navigator.clipboard.readText()).toBe(source)

  await user.click(first)
  expect(first).toHaveAttribute('aria-pressed', 'false')
  expect(block).not.toHaveClass('is-wrapped')
})

test('inline code and unrecognized or unlabeled code blocks stay plain', () => {
  const text = ['`return true`', '', '```unknown-language', 'return true', '```', '', '```', 'return true', '```'].join('\n')
  render(<AssistantReply assistantName="Redstein" text={text} onOpenSource={() => {}} />)
  const snippets = screen.getAllByRole('code')
  expect(screen.getByText('Plain text')).toBeVisible()
  expect(snippets).toHaveLength(3)
  for (const code of snippets) {
    expect(code).toHaveTextContent('return true')
    expect(code.querySelector('.token')).toBeNull()
  }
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

test('completion and reopening show the entire reply without later partial saves', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  try {
    const { bridge, finish, remount, user } = await startReply()
    const reply = 'A'.repeat(1000)
    await act(async () => finish(0, reply))
    expect(bridge.desktopChats.save.mock.calls[1][3]).toBe(reply)
    await act(async () => { vi.advanceTimersByTime(1800) })
    expect(screen.getByLabelText('Redstein’s reply').textContent).toBe(reply)
    expect(bridge.desktopChats.save).toHaveBeenCalledTimes(2)
    expect(closeBlocked()).toBe(false)

    remount()
    await user.click(await screen.findByRole('button', { name: 'Check my plan' }))
    expect(await screen.findByLabelText('Redstein’s reply')).toHaveTextContent(reply)
  } finally {
    vi.useRealTimers()
  }
})

test('completion reveals the full reply and closing stays guarded until a failed save is retried successfully', async () => {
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
    expect(screen.queryByRole('button', { name: 'Skip animation' })).toBeNull()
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
    expect(save.mock.calls[2]).toEqual(save.mock.calls[1])
    expect(requests).toHaveLength(1)
  } finally {
    vi.useRealTimers()
  }
})

test('a long API stream saves only the question and completed reply', async () => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  try {
    const { emit, bridge, chats, requests, finish } = await startReply()
    const { id, chatId } = requests[0]
    const save = bridge.desktopChats.save
    const turn = chats.get(chatId)!.exchanges[0]
    expect(turn).toMatchObject({ id, question: 'Check my plan', reply: '' })
    for (const chunk of ['Part', ' two']) {
      act(() => emit(0, chunk))
      act(() => { vi.advanceTimersByTime(200) })
      expect(screen.getByLabelText('Redstein’s reply')).toHaveTextContent(chunk.trim())
      expect(closeBlocked()).toBe(false)
      await act(async () => { vi.advanceTimersByTime(1800) })
      expect(save).toHaveBeenCalledOnce()
      expect(turn.reply).toBe('')
      expect(closeBlocked()).toBe(false)
    }

    await act(async () => finish(0, 'Part two complete'))
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1].slice(0, 4)).toEqual([chatId, id, 'Check my plan', 'Part two complete'])
    expect(turn.reply).toBe('Part two complete')
  } finally {
    vi.useRealTimers()
  }
})

test.each([
  { result: { error: 'Stream interrupted' }, message: 'Stream interrupted' },
  { result: { reply: '  \n ' }, message: 'empty reply' },
])('API discards visible text and restores the draft for a manual retry after $message', async ({ result, message }) => {
  const { emit, finish, bridge, requests, input, chats, user } = await startReply()
  act(() => emit(0, 'Unfinished'))
  await screen.findByText('Unfinished')
  await act(async () => requests[0].resolve(result))
  expect(screen.getByRole('alert')).toHaveTextContent(message)
  expect(screen.queryByLabelText('Redstein’s reply')).toBeNull()
  expect(input).toHaveValue('Check my plan')
  expect(requests).toHaveLength(1)
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(closeBlocked()).toBe(false)

  await user.type(input, '{Enter}')
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1].id).toBe(requests[0].id)
  await act(async () => finish(1, 'Fresh answer'))
  expect(chats.get(requests[0].chatId)?.exchanges).toMatchObject([
    { id: requests[0].id, question: 'Check my plan', reply: 'Fresh answer' },
  ])
  expect(bridge.desktopChats.save).toHaveBeenCalledTimes(2)
})

test('disconnect while saving the question restores the draft and waits for a manual send', async () => {
  const changeKey = simulateKeyChange()
  const { user, bridge, requests } = setupDesktop()
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  const input = screen.getByRole('textbox', { name: 'Message Redstein' })
  const save = bridge.desktopChats.save
  const persist = save.getMockImplementation()!
  let release!: () => void
  const delay = new Promise<void>(resolve => { release = resolve })
  save.mockImplementationOnce(async (...args) => {
    await delay
    return persist(...args)
  })
  await user.type(input, 'Check my plan{Enter}')
  await waitFor(() => expect(save).toHaveBeenCalledOnce())
  await changeKey('disconnect')
  await act(async () => release())
  expect(input).toHaveValue('Check my plan')
  expect(bridge.askRedstein).not.toHaveBeenCalled()

  await user.type(input, '{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0].id).toBe(save.mock.calls[0][1])
  expect(save).toHaveBeenCalledOnce()
})

test.each(['disconnect', 'replace'] as const)('API key %s discards partial text and ignores late success', async operation => {
  const changeKey = simulateKeyChange()
  const { emit, finish, input, bridge, requests, chats } = await startReply()
  bridge.stopRedstein.mockResolvedValueOnce(undefined)
  act(() => emit(0, 'Partial'))
  await screen.findByText('Partial')
  await changeKey(operation)
  expect(input).toHaveValue('Check my plan')
  expect(screen.getByRole('alert')).toHaveTextContent(/draft was restored/i)
  expect(screen.queryByLabelText('Redstein’s reply')).toBeNull()
  act(() => emit(0, ' late'))
  await act(async () => finish(0, 'Partial late answer'))
  expect(input).toHaveValue('Check my plan')
  expect(screen.queryByLabelText('Redstein’s reply')).toBeNull()
  expect(requests).toHaveLength(1)
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(chats.get(requests[0].chatId)?.exchanges[0].reply).toBe('')
})

test('API disconnect restores a background draft without changing the active chat', async () => {
  const changeKey = simulateKeyChange()
  const { user, emit, finish, bridge, requests } = await startReply()
  bridge.stopRedstein.mockResolvedValueOnce(undefined)
  await user.click(screen.getByRole('button', { name: 'New chat' }))
  const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(composer(), 'Unrelated draft')

  await changeKey('disconnect')
  expect(bridge.stopRedstein).toHaveBeenCalledExactlyOnceWith(requests[0].id)
  act(() => emit(0, 'Late text'))
  await act(async () => finish(0, 'Late answer'))
  expect(composer()).toHaveValue('Unrelated draft')
  expect(screen.queryByRole('alert')).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Check my plan' }))
  expect(composer()).toHaveValue('Check my plan')
  expect(screen.getByRole('alert')).toHaveTextContent(/draft was restored/i)
  expect(screen.queryByLabelText('Redstein’s reply')).toBeNull()
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(requests).toHaveLength(1)
})

test('manual API retry waits for disconnect cleanup and ignores the old result on the same turn', async () => {
  const changeKey = simulateKeyChange()
  const { user, bridge, input, requests, finish, chats } = await startReply()
  let release!: () => void
  bridge.stopRedstein.mockReturnValueOnce(new Promise<void>(resolve => { release = resolve }))
  await changeKey('disconnect')
  const send = () => screen.getByRole('button', { name: 'Send message' })
  expect(input).toHaveValue('Check my plan')
  expect(send()).toBeDisabled()
  await act(async () => release())
  await changeKey('replace')
  expect(requests).toHaveLength(1)
  await user.click(send())
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1].id).toBe(requests[0].id)
  await act(async () => finish(0, 'Old answer'))
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(screen.queryByText('Old answer')).toBeNull()
  await act(async () => finish(1, 'Fresh answer'))
  expect(bridge.desktopChats.save).toHaveBeenCalledTimes(2)
  expect(chats.get(requests[0].chatId)?.exchanges).toMatchObject([
    { id: requests[0].id, question: 'Check my plan', reply: 'Fresh answer' },
  ])
})

test('Stop before API text restores the draft and reuses the staged question on Send', async () => {
  const { user, bridge, requests, input } = await startReply()
  await user.click(screen.getByRole('button', { name: 'Stop response' }))
  expect(input).toHaveValue('Check my plan')
  expect(screen.queryByText('Stopped')).toBeNull()
  expect(requests).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1].id).toBe(requests[0].id)
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
})

test('Stop keeps visible API text only in memory and ignores late updates and completion', async () => {
  const { emit, finish, user, bridge, requests, chats, remount } = await startReply()
  let release!: () => void
  bridge.stopRedstein.mockReturnValueOnce(new Promise<void>(resolve => { release = resolve }))
  act(() => emit(0, 'Partial'))
  await screen.findByText('Partial')
  await user.click(screen.getByRole('button', { name: 'Stop response' }))
  expect(screen.getByText('Stopped')).toBeVisible()
  expect(bridge.stopRedstein).toHaveBeenCalledWith(requests[0].id)
  expect(closeBlocked()).toBe(false)
  act(() => emit(0, ' late'))
  await act(async () => finish(0, 'Partial late answer'))
  await act(async () => release())
  expect(screen.getByLabelText('Redstein’s reply')).toHaveTextContent(/^Partial$/)
  expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'false')
  expect(chats.get(requests[0].chatId)?.exchanges[0].reply).toBe('')
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.generateTitle).not.toHaveBeenCalled()

  remount()
  await user.click(await screen.findByRole('button', { name: 'Check my plan' }))
  expect(await screen.findByRole('button', { name: 'Retry' })).toBeEnabled()
  expect(screen.queryByLabelText('Redstein’s reply')).toBeNull()
  expect(requests).toHaveLength(1)
})
