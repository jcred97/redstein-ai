import { act, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
const button = (name: string) => screen.getByRole('button', { name })
const question = 'Where should we walk?'
const reply = 'Visit **Fort San Pedro**.\n\nThen walk to the waterfront.'
const questionAt = '2026-12-15T15:59:00Z'
const replyAt = '2026-12-15T16:01:00Z'
const localTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

async function openSavedChat(savedReply = reply) {
  const desktop = setupDesktop()
  desktop.chats.set('original', {
    id: 'original', title: 'Cebu trip',
    exchanges: [{ id: 'original-turn', question, reply: savedReply, model: 'gpt-6.2-sol', questionAt, replyAt }],
  })
  desktop.remount()
  await desktop.user.click(await screen.findByRole('button', { name: 'Cebu trip' }))
  await screen.findByText(question)
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  return desktop
}

test('reopened questions and replies show their own local timestamps beside the controls', async () => {
  await openSavedChat()
  for (const [name, timestamp] of [['Message actions', questionAt], ['Reply actions', replyAt]]) {
    const time = screen.getByRole('group', { name }).querySelector('time')
    expect(time).toHaveAttribute('datetime', timestamp)
    expect(time?.textContent).toBe(localTime.format(new Date(timestamp)))
  }
})

test('a new chat uses saved timestamps for messages and the Recents tooltip', async () => {
  const { user, bridge, requests, finish } = setupDesktop()
  const summary = { title: 'Walk', needs_title: false, questionAt }
  bridge.desktopChats.save.mockResolvedValueOnce({ ...summary, updatedAt: questionAt })
    .mockResolvedValueOnce({ ...summary, replyAt, updatedAt: replyAt })
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  await user.type(composer(), 'Go{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(screen.getByRole('group', { name: 'Message actions' }).querySelector('time')).toHaveAttribute('datetime', questionAt)
  await act(async () => finish(0, 'Yes'))
  await waitFor(() => expect(button('Walk').title).toContain(localTime.format(new Date(replyAt))))
  const actions = await screen.findByRole('group', { name: 'Reply actions' })
  expect(actions.querySelector('time')).toHaveAttribute('datetime', replyAt)
})

test('copy preserves question text and raw reply Markdown, and reports clipboard failures', async () => {
  const { user, requests } = await openSavedChat()
  await user.click(button('Copy message'))
  expect(await navigator.clipboard.readText()).toBe(question)
  await user.click(button('Copy reply'))
  expect(await navigator.clipboard.readText()).toBe(reply)
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValueOnce(new Error('Denied'))
  try {
    await user.click(button('Copy reply'))
    expect(await screen.findByText('Could not copy')).toBeVisible()
    expect(requests).toHaveLength(0)
  } finally {
    write.mockRestore()
  }
})

test('reopened pixel art has visible actions and copies every emoji and line break', async () => {
  const art = 'Pixel art 👾\n\n' + Array(8).fill('⬛⬛🟩⬛⬛⬛⬛⬛🟩⬛⬛').join('\n')
  const { user, requests } = await openSavedChat(art)
  expect(screen.getByRole('group', { name: 'Reply actions' })).toHaveAttribute('data-visible', 'true')
  expect(button('Open image in Canvas')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Open reply in canvas' })).toBeNull()
  await user.click(button('Copy reply'))
  expect(await screen.findByText('Copied')).toBeVisible()
  expect(await navigator.clipboard.readText()).toBe(art)
  expect(requests).toHaveLength(0)
})

test('editing a saved question fills the composer and Cancel edit restores its draft', async () => {
  const { user, requests, chats } = await openSavedChat()
  await user.type(composer(), 'Keep this draft')
  await user.click(button('Edit message'))
  expect(composer()).toHaveValue(question)
  await user.type(composer(), ' On Sunday?')
  await user.click(button('Cancel edit'))
  expect(composer()).toHaveValue('Keep this draft')
  expect(requests).toHaveLength(0)
  expect(chats.size).toBe(1)
})

function delayNextBranch(bridge: ReturnType<typeof setupDesktop>['bridge']) {
  const { branch } = bridge.desktopChats
  const createBranch = branch.getMockImplementation()!
  let release!: () => void
  const delay = new Promise<void>(resolve => { release = resolve })
  branch.mockImplementationOnce(async (...args) => {
    await delay
    return createBranch(...args)
  })
  return release
}

async function startDelayedBranch(action: string) {
  const desktop = await openSavedChat()
  const { user, bridge } = desktop
  const release = delayNextBranch(bridge)
  await user.click(button('Select model, current model GPT-6.2 Sol'))
  await user.click(button('GPT-6 Luna'))
  await user.click(button('Intelligence level, Medium'))
  await user.click(button('None'))
  await user.click(button(action))
  const prompt = action === 'Edit message' ? 'Where should we eat?' : question
  if (action === 'Edit message') {
    await user.clear(composer())
    await user.type(composer(), prompt)
    await user.click(button('Send in new chat'))
  }
  expect(bridge.desktopChats.branch).toHaveBeenCalledTimes(1)
  expect(desktop.requests).toHaveLength(0)
  return { ...desktop, prompt, release }
}

test.each(['Edit message', 'Regenerate reply'])('%s requests a new answer in a separate chat', async action => {
  const { chats, requests, finish, prompt, release } = await startDelayedBranch(action)
  await act(async () => release())
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0]).toMatchObject({ id: 'new-turn', chatId: 'branch-1', question: prompt })
  expect(screen.getByRole('heading', { name: 'Branch · ' + prompt })).toBeVisible()
  await act(async () => finish(0, 'New answer'))
  await waitFor(() => expect(chats.get('branch-1')?.exchanges).toEqual([
    expect.objectContaining({ id: 'new-turn', question: prompt, reply: 'New answer' }),
  ]))
  expect(chats.get('original')?.exchanges).toEqual([
    expect.objectContaining({ id: 'original-turn', question, reply }),
  ])
})

test.each(['Edit message', 'Regenerate reply'])('%s starts one background reply after navigating away during branch creation', async action => {
  const { user, chats, requests, finish, prompt, release } = await startDelayedBranch(action)
  const original = structuredClone(chats.get('original'))
  await user.click(button('New chat'))
  await user.click(button('Select model, current model GPT-6.2 Sol'))
  await user.click(button('GPT-6.2 Astra'))
  const draft = composer()
  await user.type(draft, 'Other draft')
  expect(requests).toHaveLength(0)
  await act(async () => release())

  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0]).toMatchObject({
    id: 'new-turn', chatId: 'branch-1', question: prompt, model: 'gpt-6-luna', effort: 'none',
  })
  expect(draft).toHaveFocus()
  await act(async () => finish(0, 'New answer'))
  await waitFor(() => expect(chats.get('branch-1')?.exchanges).toMatchObject([
    { id: 'new-turn', question: prompt, reply: 'New answer' },
  ]))
  expect(composer()).toHaveValue('Other draft')
  expect(button('Select model, current model GPT-6.2 Astra')).toBeVisible()
  expect(draft).toHaveFocus()
  expect(chats.get('original')).toEqual(original)
  await user.click(button('Branch · ' + prompt))
  expect(await screen.findByText('New answer')).toBeVisible()
  expect(requests).toHaveLength(1)
})

test('leaving the workspace during regeneration keeps the original chat selected on return', async () => {
  const { user, bridge, requests, finish } = await openSavedChat()
  const release = delayNextBranch(bridge)
  await user.type(composer(), 'Follow up')
  await user.click(button('Regenerate reply'))
  await user.click(button('My desk'))
  await act(async () => release())
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0]).toMatchObject({ chatId: 'branch-1', question })
  await act(async () => finish(0, 'New answer'))
  expect(screen.getByRole('heading', { name: 'My desk' })).toBeVisible()
  await user.click(button('Ask Redstein'))
  expect(screen.getByRole('heading', { name: 'Cebu trip' })).toBeVisible()
  expect(composer()).toHaveValue('Follow up')
  await user.click(button('Branch · ' + question))
  expect(await screen.findByText('New answer')).toBeVisible()
  expect(requests).toHaveLength(1)
})

test('a failed branch keeps the edit and the original draft available', async () => {
  const { user, requests, bridge, chats } = await openSavedChat()
  bridge.desktopChats.branch.mockResolvedValueOnce({ error: 'Could not create a new chat.' })
  await user.type(composer(), 'Keep this draft')
  await user.click(button('Edit message'))
  await user.clear(composer())
  await user.type(composer(), 'Plan a shorter walk{Enter}')
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not create a new chat.')
  expect(composer()).toHaveValue('Plan a shorter walk')
  await user.keyboard('{Escape}')
  expect(composer()).toHaveValue('Keep this draft')
  expect(requests).toHaveLength(0)
  expect(chats.size).toBe(1)
})

async function switchModelAfterFailure() {
  const desktop = setupDesktop()
  const { user, requests, fail } = desktop
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  await user.type(composer(), 'Sample{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  await act(async () => fail(0, 'Network unavailable'))
  expect(composer()).toHaveValue('Sample')
  await user.click(button('Select model, current model GPT-6.2 Sol'))
  await user.click(button('GPT-6 Luna'))
  return desktop
}

test.each(['Enter', 'Send message', 'Retry'])('%s branches an unchanged failed question after a model switch', async action => {
  const { user, bridge, requests, finish, chats } = await switchModelAfterFailure()
  const original = requests[0]
  if (action === 'Enter') await user.type(composer(), '{Enter}')
  else await user.click(button(action))

  await waitFor(() => expect(requests).toHaveLength(2))
  expect(bridge.desktopChats.branch).toHaveBeenCalledTimes(1)
  expect(bridge.desktopChats.branch).toHaveBeenCalledWith(original.chatId, original.id, 'Sample', 'gpt-6-luna')
  expect(requests[1]).toMatchObject({ chatId: 'branch-1', id: 'new-turn', question: 'Sample', model: 'gpt-6-luna' })
  await act(async () => finish(1, 'New answer'))
  await screen.findByText('New answer')
  expect(chats.get('branch-1')?.exchanges).toEqual([
    expect.objectContaining({ id: 'new-turn', question: 'Sample', reply: 'New answer', model: 'gpt-6-luna' }),
  ])
  expect(chats.get(original.chatId)?.exchanges).toEqual([
    expect.objectContaining({ id: original.id, question: 'Sample', reply: '', model: 'gpt-6.2-sol' }),
  ])
})

test('a background retry branch can be opened mid-reply and retried after a failure', async () => {
  const { user, bridge, requests, fail, finish } = await switchModelAfterFailure()
  const release = delayNextBranch(bridge)
  await user.click(button('Retry'))
  await user.click(button('New chat'))
  await user.type(composer(), 'Other draft')
  await act(async () => release())
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(screen.getByRole('status', { name: 'Reply in progress for Branch · Sample' })).toBeVisible()
  await user.click(button('Branch · Sample'))
  expect(button('Stop response')).toBeEnabled()
  expect(requests).toHaveLength(2)
  await user.click(button('Draft · Other draft'))
  await act(async () => fail(1, 'Service unavailable'))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(composer()).toHaveValue('Other draft')

  await user.click(button('Branch · Sample'))
  expect(screen.getByRole('alert')).toHaveTextContent('Service unavailable')
  expect(composer()).toHaveValue('Sample')
  await user.click(button('Retry'))
  await waitFor(() => expect(requests).toHaveLength(3))
  expect(requests[2]).toMatchObject({ chatId: 'branch-1', id: 'new-turn', model: 'gpt-6-luna' })
  expect(bridge.desktopChats.branch).toHaveBeenCalledTimes(1)
  await act(async () => finish(2, 'Recovered'))
  expect(await screen.findByText('Recovered')).toBeVisible()
})

test('a failed branch leaves the restored question ready to retry with the selected model and level', async () => {
  const { user, bridge, requests, chats } = await switchModelAfterFailure()
  await user.click(button('Intelligence level, Medium'))
  await user.click(button('None'))
  bridge.desktopChats.branch.mockResolvedValueOnce({ error: 'Could not create a new chat.' })
  await user.click(button('Send message'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not create a new chat.')
  expect(composer()).toHaveValue('Sample')
  expect(requests).toHaveLength(1)
  expect(chats.size).toBe(1)

  await user.type(composer(), '{Enter}')
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1]).toMatchObject({ chatId: 'branch-1', question: 'Sample', model: 'gpt-6-luna', effort: 'none' })
  expect(chats.get(requests[0].chatId)?.exchanges).toHaveLength(1)
})

test('adding a file to the restored question sends a new turn with that file in the original chat', async () => {
  const { user, bridge, requests } = await switchModelAfterFailure()
  await user.upload(screen.getByLabelText('Choose attachments'), new File(['Details'], 'notes.txt'))
  await screen.findByRole('button', { name: 'Remove notes.txt' })
  await user.click(button('Send message'))
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(bridge.desktopChats.branch).not.toHaveBeenCalled()
  expect(requests[1]).toMatchObject({ chatId: requests[0].chatId, question: 'Sample', model: 'gpt-6-luna' })
  expect(requests[1].id).not.toBe(requests[0].id)
  expect(bridge.desktopChats.save.mock.calls[1][5]).toMatchObject([{ name: 'notes.txt' }])
})

test('Retry resends the failed turn without duplicating its message', async () => {
  const { user, requests, fail, finish, chats } = await openSavedChat()
  await user.type(composer(), 'And after lunch?{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  await act(async () => fail(0, 'Network unavailable'))
  await user.clear(composer())
  await user.type(composer(), 'Another question')
  await user.click(button('Retry'))
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1]).toMatchObject({ id: requests[0].id, chatId: 'original', question: 'And after lunch?' })
  await act(async () => finish(1, 'Try the market'))
  await screen.findByText('Try the market')
  expect(composer()).toHaveValue('Another question')
  expect(chats.get('original')?.exchanges).toHaveLength(2)
})
