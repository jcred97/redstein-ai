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

async function openSavedChat() {
  const desktop = setupDesktop()
  desktop.chats.set('original', {
    id: 'original', title: 'Cebu trip',
    exchanges: [{ id: 'original-turn', question, reply, model: 'gpt-6.2-sol', questionAt, replyAt }],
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

test.each(['Edit message', 'Regenerate reply'])('%s requests a new answer in a separate chat', async action => {
  const { user, chats, requests, finish } = await openSavedChat()
  await user.click(button(action))
  const prompt = action === 'Edit message' ? 'Where should we eat?' : question
  if (action === 'Edit message') {
    await user.clear(composer())
    await user.type(composer(), prompt)
    await user.click(button('Send in new chat'))
  }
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
