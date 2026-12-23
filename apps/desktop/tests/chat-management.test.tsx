import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { setupDesktop } from './desktop'

const history = () => within(screen.getByRole('list'))
const chat = (name: string) => history().queryByRole('button', { name })
const filter = () => screen.getByRole('combobox', { name: 'Filter chats' })
const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })

async function setupChats() {
  const desktop = setupDesktop()
  const { chats, user, remount } = desktop
  chats.set('travel', {
    id: 'travel', title: 'Cebu weekend plans',
    exchanges: [{ id: 'first', question: 'Where?', reply: 'Cebu', model: 'gpt-6.2-sol' }],
  })
  chats.set('budget', { id: 'budget', title: 'Weekend budget', exchanges: [] })
  chats.set('old', { id: 'old', title: 'Cebu photos', archived: true, exchanges: [] })
  remount()
  await history().findByRole('button', { name: 'Cebu weekend plans' })
  async function choose(title: string, action: string) {
    const more = history().getByRole('button', { name: 'More options for ' + title })
    const row = within(more.closest('li')!)
    await user.click(more)
    await user.click(row.getByRole('button', { name: action }))
  }
  return { ...desktop, choose }
}

test('Ask Redstein opens saved project chats without loading or showing project tools', async () => {
  const { chats, user, remount, bridge } = setupDesktop()
  chats.set('plans', {
    id: 'plans', title: 'Itinerary', projectId: 'trip',
    exchanges: [{ id: 'first', question: 'Destination?', reply: 'Cebu', model: 'gpt-6.2-sol' }],
  })
  remount()
  await user.click(await history().findByRole('button', { name: 'Itinerary' }))
  expect(await screen.findByText('Cebu')).toBeVisible()
  expect(bridge.desktopChats.projects).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: 'Open reply in canvas' })).toBeEnabled()
  expect(bridge.desktopChats.canvasDocuments).not.toHaveBeenCalled()
  for (const name of ['All projects', 'New project', 'Project context']) {
    expect(screen.queryByRole('button', { name })).toBeNull()
  }
  await user.click(history().getByRole('button', { name: 'More options for Itinerary' }))
  expect(history().getByRole('button', { name: 'Rename' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Move to project' })).toBeNull()
  expect(bridge.desktopChats.update).not.toHaveBeenCalled()
  expect(chats.get('plans')?.projectId).toBe('trip')
})

test('delete focuses Cancel and dismisses without deleting the chat', async () => {
  const { choose, bridge } = await setupChats()
  await choose('Weekend budget', 'Delete chat')
  const dialog = screen.getByRole('dialog', { name: 'Delete chat?' })
  expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
  fireEvent(dialog, new Event('cancel', { cancelable: true }))
  expect(dialog).not.toBeInTheDocument()
  expect(bridge.desktopChats.delete).not.toHaveBeenCalled()
  expect(chat('Weekend budget')).toBeVisible()
})

test('canceling a rename preserves the draft and saving a rename updates the active chat and Recents', async () => {
  const { user, choose, bridge, remount } = await setupChats()
  await user.click(chat('Cebu weekend plans')!)
  await user.type(composer(), 'Keep my draft')
  const dialog = () => within(screen.getByRole('dialog', { name: 'Rename chat' }))
  const title = () => dialog().getByRole('textbox', { name: 'Chat title' })
  await choose('Cebu weekend plans', 'Rename')
  expect(title()).toHaveValue('Cebu weekend plans')
  expect(title()).toHaveSelection('Cebu weekend plans')
  await user.clear(title())
  expect(dialog().getByRole('button', { name: 'Save' })).toBeDisabled()
  await user.click(dialog().getByRole('button', { name: 'Cancel' }))
  expect(bridge.desktopChats.update).not.toHaveBeenCalled()
  expect(composer()).toHaveValue('Keep my draft')
  await choose('Cebu weekend plans', 'Rename')
  await user.clear(title())
  await user.type(title(), 'Cebu itinerary')
  await user.click(dialog().getByRole('button', { name: 'Save' }))
  expect(await screen.findByRole('heading', { name: 'Cebu itinerary' })).toBeVisible()
  expect(composer()).toHaveValue('Keep my draft')
  remount()
  expect(await history().findByRole('button', { name: 'Cebu itinerary' })).toBeVisible()
})

test('pinning survives archiving, reloading and restoring a conversation', async () => {
  const { user, choose, remount, bridge } = await setupChats()
  await choose('Weekend budget', 'Pin chat')
  await user.selectOptions(filter(), 'pinned')
  expect(chat('Cebu weekend plans')).toBeNull()
  await choose('Weekend budget', 'Archive chat')
  remount()
  await history().findByRole('button', { name: 'Cebu weekend plans' })
  expect(chat('Weekend budget')).toBeNull()
  await user.selectOptions(filter(), 'archived')
  expect(chat('Cebu weekend plans')).toBeNull()
  await choose('Weekend budget', 'Restore chat')
  await user.selectOptions(filter(), 'pinned')
  await choose('Weekend budget', 'Unpin chat')
  await user.selectOptions(filter(), 'recent')
  expect(chat('Weekend budget')).toBeVisible()
  expect(bridge.desktopChats.delete).not.toHaveBeenCalled()
})

test('search matches every word in any order and includes archived chats only when requested', async () => {
  const { user } = await setupChats()
  expect(chat('Cebu photos')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Search chats' }))
  const search = screen.getByRole('searchbox', { name: 'Search chats' })
  await user.type(search, 'WEEKEND cebu')
  expect(chat('Cebu weekend plans')).toBeVisible()
  expect(chat('Weekend budget')).toBeNull()
  await user.clear(search)
  await user.selectOptions(filter(), 'all')
  await user.type(search, 'Cebu')
  expect(chat('Cebu photos')).toBeVisible()
  expect(chat('Cebu weekend plans')).toBeVisible()
  expect(chat('Weekend budget')).toBeNull()
})

test('history and compact picker show one list ordered by last update, newest first', async () => {
  const { chats, remount } = setupDesktop()
  for (const [id, updatedAt] of [
    ['old', '2025-01-01T10:00:00Z'],
    ['morning', '2025-03-10T09:00:00Z'],
    ['evening', '2025-03-10T18:00:00Z'],
  ]) {
    chats.set(id, { id, title: 'Chat ' + id, updatedAt, exchanges: [], pinned: id === 'old' })
  }
  remount()
  await history().findByRole('button', { name: 'Chat old' })
  const expected = ['Chat evening', 'Chat morning', 'Chat old']
  expect(history().queryByRole('heading')).toBeNull()
  expect(history().getAllByRole('button', { name: /^Chat / }).map(item => item.textContent)).toEqual(expected)
  const picker = screen.getByRole('combobox', { name: 'Recent chats' })
  expect(within(picker).queryByRole('group')).toBeNull()
  expect(within(picker).getAllByRole('option', { name: /^Chat / }).map(item => item.textContent)).toEqual(expected)
})

test('a delayed automatic title cannot overwrite a manual rename', async () => {
  const { user, bridge, finish, requests } = setupDesktop()
  let resolveTitle!: (value: { title: string }) => void
  bridge.desktopChats.generateTitle.mockReturnValueOnce(new Promise(resolve => { resolveTitle = resolve }))
  bridge.desktopChats.save.mockResolvedValue({ title: 'Hello', needs_title: true })
  await screen.findByRole('button', { name: /current model GPT-6\.2 Sol/ })
  await user.type(composer(), 'Hello{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  await act(async () => finish(0, 'Hi'))
  await waitFor(() => expect(bridge.desktopChats.generateTitle).toHaveBeenCalled())
  bridge.desktopChats.update.mockResolvedValueOnce({ id: requests[0].chatId, title: 'My title' })
  const header = within(screen.getByRole('main'))
  await user.click(await header.findByRole('button', { name: 'More options for Hello' }))
  await user.click(header.getByRole('button', { name: 'Rename' }))
  const title = screen.getByRole('textbox', { name: 'Chat title' })
  await user.clear(title)
  await user.type(title, 'My title{Enter}')
  await act(async () => resolveTitle({ title: 'Late suggestion' }))
  expect(chat('My title')).toBeVisible()
  expect(header.getByRole('heading', { name: 'My title' })).toBeVisible()
})
