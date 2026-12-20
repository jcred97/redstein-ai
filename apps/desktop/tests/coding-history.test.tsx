import { act, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const input = () => screen.getByRole('textbox', { name: 'Coding message' })
const filter = () => screen.getByRole('combobox', { name: 'Search in' })
const sidebar = () => within(screen.getByRole('navigation', { name: 'Coding sidebar' }))

async function setup() {
  const preference = vi.fn().mockResolvedValue({ accountKey: 'a', model: 'other' })
  const send = vi.fn<Window['sendCodexMessage']>().mockResolvedValue({ status: 'success', text: 'Follow-up' })
  vi.stubGlobal('sendCodexMessage', send)
  vi.stubGlobal('codexModelPreference', { read: preference })
  const desktop = setupDesktop()
  desktop.chats.set('ask', { id: 'ask', title: 'Private chat', exchanges: [] })
  for (const [id, title] of [['a', 'API task'], ['b', 'Desktop task'], ['c', 'Old task']]) {
    desktop.codingProjects.set(id, 'Project ' + id)
    desktop.codingChats.set(id, {
      id, title, projectId: id, archived: id === 'c', accountKey: id,
      provider: 'openai', connection: 'chatgpt', mode: 'codex',
      exchanges: [{ id: id + '-turn', model: id, question: 'Question ' + id, reply: 'Answer ' + id, connection: 'chatgpt' }],
    })
  }
  await desktop.user.click(button('Coding'))
  await screen.findByRole('button', { name: 'API task' })
  return { ...desktop, send, preference }
}

test('Coding groups chats, searches all active titles and archives only in its own workspace', async () => {
  const { user, bridge, remount } = await setup()
  expect(bridge.desktopChats.list).toHaveBeenCalledWith('coding')
  expect(within(screen.getByRole('list', { name: 'Project a chats' })).getByText('API task')).toBeVisible()
  await user.click(button('Collapse Project a'))
  expect(screen.queryByText('API task')).toBeNull()
  await user.click(button('Search projects'))
  await user.selectOptions(filter(), 'recent')
  expect(button('API task')).toBeVisible()
  expect(button('Desktop task')).toBeVisible()
  expect(screen.queryByText('Private chat')).toBeNull()
  expect(screen.queryByText('Old task')).toBeNull()
  await user.type(screen.getByRole('searchbox', { name: 'Search chats' }), 'task api')
  expect(screen.queryByText('Desktop task')).toBeNull()
  await user.click(button('API task'))
  await user.click(await screen.findByRole('button', { name: 'Archive chat' }))
  expect(bridge.desktopChats.update).toHaveBeenCalledWith('a', { archived: true }, 'coding')
  expect(sidebar().queryByText('API task')).toBeNull()
  remount()
  await user.click(button('Coding'))
  await user.click(button('Search projects'))
  await user.selectOptions(filter(), 'archived')
  expect(button('Old task')).toBeVisible()
  await user.click(button('API task'))
  expect(await screen.findByText('Answer a')).toBeVisible()
  await user.click(button('Unarchive chat'))
  await user.click(button('Ask Redstein'))
  expect(await screen.findByRole('button', { name: 'Private chat' })).toBeVisible()
  expect(screen.queryByText('API task')).toBeNull()
})

test('Coding restores retained drafts, locks saved bindings and resumes from the saved turn', async () => {
  const { user, send, bridge } = await setup()
  await user.click(button('Project b'))
  await user.type(input(), 'Keep draft')
  await user.click(button('API task'))
  expect(await screen.findByText('Answer a')).toBeVisible()
  expect(button('Select model, current model a')).toBeDisabled()
  await user.type(input(), 'Another draft')
  await user.click(button('Desktop task'))
  expect(await screen.findByText(/original ChatGPT account/)).toBeVisible()
  await user.type(input(), 'Blocked{Enter}')
  expect(send).not.toHaveBeenCalled()
  await user.click(button('Search projects'))
  await user.selectOptions(filter(), 'drafts')
  await user.click(button('Draft · Keep draft'))
  expect(input()).toHaveValue('Keep draft')
  expect(button('Choose project')).toHaveTextContent('Project b')
  await user.click(button('Draft · Another draft'))
  expect(input()).toHaveValue('Another draft')
  await waitFor(() => expect(button('Send message')).toBeEnabled())
  await user.click(button('Send message'))
  expect(await screen.findByText('Follow-up')).toBeVisible()
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(String), {
    workspace: 'coding', chatId: 'a', previousTurnId: 'a-turn', projectId: 'a',
    model: 'a', accountKey: 'a', prompt: 'Another draft',
  })
  expect(bridge.desktopChats.load).toHaveBeenCalledTimes(2)
})

test('background Coding replies save once while the other chat keeps its own draft', async () => {
  const { user, send, bridge } = await setup()
  let finish!: () => void
  send.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ status: 'success', text: 'Finished A', outputTokens: 43 })
  }))
  await user.click(button('API task'))
  await screen.findByText('Answer a')
  await user.type(input(), 'Continue{Enter}')
  await user.click(button('Desktop task'))
  await screen.findByText('Answer b')
  await user.type(input(), 'Draft B')
  await act(async () => finish())
  await waitFor(() => expect(bridge.desktopChats.save).toHaveBeenCalledOnce())
  expect(screen.queryByText('Finished A')).toBeNull()
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  await waitFor(() => expect(sidebar().queryByLabelText('Reply in progress')).toBeNull())
  expect(input()).toHaveValue('Draft B')
  await user.click(button('API task'))
  expect(await screen.findByText('Finished A')).toBeVisible()
  expect(screen.getByLabelText('Reply statistics')).toHaveTextContent(/43 output tokens .* Normal requested · Unreported/)
  await user.click(button('Desktop task'))
  expect(input()).toHaveValue('Draft B')
})

test('stale chat loads and exports cannot follow the user out of Coding', async () => {
  const { user, bridge } = await setup()
  let release!: () => void
  bridge.desktopChats.load.mockImplementationOnce(() => new Promise(resolve => {
    release = () => resolve({ error: 'Stale error' })
  }))
  await user.click(button('Desktop task'))
  await user.click(button('API task'))
  await screen.findByText('Answer a')
  await act(async () => release())
  expect(screen.queryByText('Stale error')).toBeNull()
  for (const kind of ['chat', 'reply']) {
    await user.click(button('Export ' + kind))
    expect(screen.getByRole('dialog')).toBeVisible()
    await user.click(button('Ask Redstein'))
    expect(screen.queryByRole('dialog')).toBeNull()
    await user.click(button('Coding'))
    expect(screen.queryByRole('dialog')).toBeNull()
  }
})
