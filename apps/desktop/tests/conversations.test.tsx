import { act, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
const newChat = () => screen.getByRole('button', { name: 'New chat' })
const recents = () => within(screen.getByRole('list'))

async function startChat() {
  const desktop = setupDesktop()
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  await desktop.user.type(composer(), 'First question{Enter}')
  await waitFor(() => expect(desktop.requests).toHaveLength(1))
  return desktop
}

async function savedChat() {
  const desktop = await startChat()
  await act(async () => { desktop.finish(0, 'Saved answer') })
  await recents().findByRole('button', { name: 'More options for First question' })
  return desktop
}

test('first send keeps the composer focused as the conversation opens and New chat resets the heading', async () => {
  const { user, finish } = setupDesktop()
  expect(screen.getByRole('heading', { name: 'Ask Redstein' })).toBeInTheDocument()
  const input = composer()
  expect(input).toHaveAttribute('placeholder', 'What would you like to work on?')
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  await user.type(input, 'Travel plans{Enter}')
  expect(await screen.findByRole('heading', { name: 'Travel plans' })).toBeInTheDocument()
  expect(composer()).toBe(input)
  expect(input).toHaveFocus()
  expect(input).toHaveAttribute('placeholder', 'Message Redstein…')
  await act(async () => finish(0, 'Where would you like to go?'))
  const reply = await screen.findByRole('article', { name: 'Redstein’s reply' })
  await waitFor(() => expect(reply).toHaveTextContent(/^Where would you like to go\?$/))
  const logo = document.querySelector('.title-bar img')
  expect(logo).toBeVisible()
  expect(logo).toHaveAttribute('src', './redstein.svg')
  expect(screen.getByText('Redstein', { selector: '.title-bar .wordmark' })).toBeVisible()
  await user.click(newChat())
  expect(screen.getByRole('heading', { name: 'Ask Redstein' })).toBeInTheDocument()
  expect(composer()).toHaveAttribute('placeholder', 'What would you like to work on?')
})

test('Send requires a nonblank draft and switches to Stop while the reply streams', async () => {
  const { user, requests, emit, finish } = setupDesktop()
  const send = () => screen.getByRole('button', { name: 'Send message' })
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  await user.type(composer(), '   ')
  expect(send()).toBeDisabled()
  await user.type(composer(), 'Hello')
  expect(send()).toBeEnabled()
  await user.click(send())
  await waitFor(() => expect(requests).toHaveLength(1))
  act(() => emit(0, 'Hi'))
  expect(screen.getByRole('button', { name: 'Stop response' })).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Send message' })).toBeNull()
  await act(async () => finish(0, 'Hi there'))
  expect(await screen.findByRole('button', { name: 'Send message' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Stop response' })).toBeNull()
})

test.each(['Finance', 'Coding', 'Settings'])('a reply finishes and saves once while viewing %s', async workspace => {
  const { user, requests, finish, chats, bridge } = await startChat()
  const { chatId } = requests[0]
  const button = (name: string) => screen.getByRole('button', { name })
  if (workspace === 'Settings') {
    vi.stubGlobal('chatGPTSignIn', { account: async () => null })
    vi.stubGlobal('openAISettings', { status: async () => ({ suffix: null }) })
    await user.click(button('JR profile and settings'))
  }
  await user.click(button(workspace))
  expect(screen.queryByRole('textbox', { name: 'Message Redstein' })).toBeNull()

  await act(async () => finish(0, 'Background answer'))
  await waitFor(() => expect(chats.get(chatId)?.exchanges).toMatchObject([
    { question: 'First question', reply: 'Background answer' },
  ]))
  await user.click(button('Ask Redstein'))
  expect(screen.getByRole('heading', { name: 'First question' })).toBeVisible()
  expect(await screen.findByText('Background answer')).toBeVisible()
  const saves = bridge.desktopChats.save.mock.calls
  expect(saves.filter(([id, , , reply]) => id === chatId && reply === 'Background answer')).toHaveLength(1)
  expect(requests).toHaveLength(1)
  expect(bridge.stopRedstein).not.toHaveBeenCalled()
})

test('a background reply finishes in its own chat while another reply is streaming', async () => {
  const { user, requests, emit, finish, chats, bridge, remount } = await startChat()
  const first = requests[0].chatId
  await user.click(newChat())
  await user.type(composer(), 'Second question{Enter}')
  await waitFor(() => expect(requests).toHaveLength(2))
  const second = requests[1].chatId
  expect(second).not.toBe(first)
  expect(recents().getAllByRole('status')).toHaveLength(2)
  expect(recents().queryByRole('button', { name: /More options/ })).toBeNull()

  act(() => {
    emit(0, 'Alpha')
    emit(1, 'Beta')
  })
  await screen.findByText('Beta')
  await act(async () => requests[0].resolve({ reply: 'Alpha', outputTokens: 42, reportedSpeed: 'fast' }))
  await recents().findByRole('button', { name: 'More options for First question' })
  expect(chats.get(first)?.exchanges[0].reply).toBe('Alpha')
  expect(screen.queryByText('Alpha')).toBeNull()
  expect(recents().getByRole('status')).toHaveAccessibleName('Reply in progress for Second question')
  expect(screen.getByRole('button', { name: 'Stop response' })).toBeEnabled()
  await act(async () => { finish(1, 'Beta') })
  await waitFor(() => expect(chats.get(second)?.exchanges[0].reply).toBe('Beta'))
  expect(bridge.stopRedstein).not.toHaveBeenCalled()
  const summary = await screen.findByLabelText('Reply statistics')
  expect(summary).toHaveTextContent('Normal requested · Unreported')
  expect(summary).not.toHaveTextContent(/output tokens|tokens\/s/)
  await user.click(recents().getByRole('button', { name: 'First question' }))
  expect(await screen.findByLabelText('Reply statistics')).toHaveTextContent(/42 output tokens .* Normal requested · Fast used/)
  expect(chats.get(first)?.exchanges[0]).not.toHaveProperty('statistics')
  remount()
  await user.click(await screen.findByRole('button', { name: 'First question' }))
  await screen.findByText('Alpha')
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
})

test('switching back to a streaming chat and stopping it leaves the other stream active', async () => {
  const { user, requests, emit, finish, chats, bridge } = await startChat()
  act(() => emit(0, 'First part'))
  await screen.findByText('First part')
  await user.click(newChat())
  await user.type(composer(), 'Other chat{Enter}')
  await waitFor(() => expect(requests).toHaveLength(2))
  act(() => {
    emit(0, ' continued')
    emit(1, 'Second part')
  })
  await screen.findByText('Second part')
  await user.click(recents().getByRole('button', { name: 'First question' }))
  await screen.findByText('First part continued')
  expect(screen.queryByText('Second part')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Stop response' }))
  expect(bridge.stopRedstein).toHaveBeenCalledExactlyOnceWith(requests[0].id)
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  expect(recents().getByRole('status')).toHaveAccessibleName('Reply in progress for Other chat')
  await user.click(recents().getByRole('button', { name: 'Other chat' }))
  act(() => {
    emit(0, ' ignored')
    emit(1, ' continued')
  })
  await screen.findByText('Second part continued')
  expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'true')
  await act(async () => finish(1, 'Second part continued.'))
  await waitFor(() => expect(chats.get(requests[1].chatId)?.exchanges[0].reply).toBe('Second part continued.'))
  expect(chats.get(requests[0].chatId)?.exchanges[0].reply).toBe('First part continued')
})

test('unsent model and effort changes stay with the follow-up draft in a saved chat', async () => {
  const { user, requests, finish } = await savedChat()
  await user.type(composer(), 'Unsent draft')
  await user.click(screen.getByRole('button', { name: /^Select model/ }))
  await user.click(screen.getByRole('button', { name: 'GPT-6 Luna' }))
  await user.click(screen.getByRole('button', { name: 'Intelligence level, Medium' }))
  await user.click(screen.getByRole('button', { name: 'None' }))
  await user.click(newChat())
  await user.type(composer(), 'Next chat{Enter}')
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1]).toMatchObject({ model: 'gpt-6.2-sol', effort: 'medium' })
  await act(async () => finish(1, 'Done'))
  await screen.findByText('Done')
  await user.click(recents().getByRole('button', { name: 'First question' }))
  expect(composer()).toHaveValue('Unsent draft')
  expect(screen.getByRole('button', { name: /current model GPT-6 Luna/ })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Intelligence level, None' })).toBeVisible()
})

test('collapsing and expanding the chat sidebar preserves the composer draft', async () => {
  const { user } = setupDesktop()
  await user.type(composer(), 'Keep this draft')
  await user.click(screen.getByRole('button', { name: 'Collapse chat sidebar', expanded: true }))
  expect(composer()).toHaveValue('Keep this draft')
  await user.click(screen.getByRole('button', { name: 'Expand chat sidebar', expanded: false }))
  expect(screen.getByRole('button', { name: 'Collapse chat sidebar', expanded: true })).toBeInTheDocument()
  expect(composer()).toHaveValue('Keep this draft')
})

test('Search chats filters recent titles regardless of case and Escape resets the search', async () => {
  const { user, requests, finish } = await savedChat()
  await user.click(newChat())
  await user.type(composer(), 'Travel plans{Enter}')
  await waitFor(() => expect(requests).toHaveLength(2))
  await act(async () => finish(1, 'First destination'))

  const search = screen.getByRole('button', { name: 'Search chats' })
  expect(screen.queryByRole('searchbox')).toBeNull()
  await user.click(search)
  const input = screen.getByRole('searchbox', { name: 'Search chats' })
  await user.type(input, 'fIRSt')
  expect(recents().getByRole('button', { name: 'First question' })).toBeInTheDocument()
  expect(recents().queryByRole('button', { name: 'Travel plans' })).toBeNull()

  await user.keyboard('{Escape}')
  expect(screen.queryByRole('searchbox')).toBeNull()
  expect(search).toHaveFocus()
  expect(recents().getByRole('button', { name: 'Travel plans' })).toBeInTheDocument()
  await user.click(search)
  expect(screen.getByRole('searchbox')).toHaveValue('')
})

test('filtering out the active chat and clearing search preserves its unsent draft', async () => {
  const { user, requests } = await savedChat()
  await user.type(composer(), 'Unsent follow-up')
  await user.click(screen.getByRole('button', { name: 'Search chats' }))
  await user.type(screen.getByRole('searchbox'), 'missing')
  expect(screen.getByText('No matching chats')).toBeInTheDocument()
  expect(composer()).toHaveValue('Unsent follow-up')
  await user.click(screen.getByRole('button', { name: 'Clear search' }))
  expect(screen.getByRole('searchbox')).toHaveValue('')
  expect(recents().getByRole('button', { name: 'First question' })).toHaveAttribute('aria-current', 'page')
  expect(composer()).toHaveValue('Unsent follow-up')
  expect(requests).toHaveLength(1)
})

test('a follow-up draft and a new-chat draft survive switching independently', async () => {
  const { user, requests, chats, bridge } = await savedChat()
  await user.type(composer(), 'Follow up')
  await user.click(newChat())
  expect(composer()).toHaveValue('')
  await user.type(composer(), 'Other draft')
  await user.click(recents().getByRole('button', { name: 'First question' }))
  expect(composer()).toHaveValue('Follow up')
  await user.click(recents().getByRole('button', { name: 'Draft · Other draft' }))
  expect(composer()).toHaveValue('Other draft')
  expect(bridge.desktopChats.load).not.toHaveBeenCalled()
  expect(requests).toHaveLength(1)
  expect(chats.size).toBe(1)
})

test('reopening a saved chat restores its transcript and routes follow-ups to that chat', async () => {
  const { user, requests, chats, finish, bridge } = await savedChat()
  const id = requests[0].chatId
  await user.click(newChat())
  expect(screen.queryByRole('log')).toBeNull()
  await user.click(recents().getByRole('button', { name: 'First question' }))
  const log = within(await screen.findByRole('log', { name: 'Conversation' }))
  expect(bridge.desktopChats.load).toHaveBeenCalledWith(id)
  expect(log.getByText('First question')).toBeInTheDocument()
  const reply = log.getByRole('article', { name: 'Redstein’s reply' })
  expect(reply).toHaveTextContent(/^Saved answer$/)
  await user.type(composer(), 'Follow up{Enter}')
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1].chatId).toBe(id)
  await act(async () => { finish(1, 'Next answer') })
  await waitFor(() => expect(chats.get(id)?.exchanges[1]?.reply).toBe('Next answer'))
  expect(log.getAllByRole('article', { name: 'Your message' })).toHaveLength(2)
})

test('deletion requires confirmation and clears the active conversation after success', async () => {
  const { user, requests, chats, bridge, remount } = await savedChat()
  const id = requests[0].chatId
  async function openDeleteDialog() {
    await user.click(recents().getByRole('button', { name: 'More options for First question' }))
    await user.click(recents().getByRole('button', { name: 'Delete chat' }))
    return within(await screen.findByRole('dialog', { name: 'Delete chat?' }))
  }

  const dialog = await openDeleteDialog()
  await user.click(dialog.getByRole('button', { name: 'Cancel' }))
  expect(bridge.desktopChats.delete).not.toHaveBeenCalled()
  expect(screen.getByText('Saved answer')).toBeInTheDocument()

  const confirmed = await openDeleteDialog()
  await user.click(confirmed.getByRole('button', { name: 'Delete chat' }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(bridge.desktopChats.delete).toHaveBeenCalledExactlyOnceWith(id)
  expect(chats.has(id)).toBe(false)
  expect(recents().queryByRole('button', { name: 'First question' })).toBeNull()
  expect(screen.queryByRole('log')).toBeNull()
  expect(screen.getByRole('heading', { name: 'Ask Redstein' })).toBeInTheDocument()
  remount()
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  expect(bridge.desktopChats.list).toHaveBeenCalledTimes(2)
  expect(recents().queryByRole('button', { name: 'First question' })).toBeNull()
})
