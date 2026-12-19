import { screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const project = () => screen.findByRole('combobox', { name: 'Coding project' })
const draft = () => screen.getByRole('textbox', { name: 'Message Redstein' })

async function setup() {
  vi.stubGlobal('codexModelPreference', { read: async () => ({ accountKey: 'account-a', model: 'model-a' }) })
  const desktop = setupDesktop()
  desktop.projects.set('ask', 'Private project')
  desktop.codingProjects.set('destination', 'Desktop')
  desktop.chats.set('legacy', {
    id: 'legacy', title: 'Earlier Codex', mode: 'codex', connection: 'chatgpt', projectId: 'ask', accountKey: 'account-a',
    exchanges: [{ id: 'turn', question: 'First', reply: 'Saved reply', model: 'model-a', connection: 'chatgpt' }],
  })
  desktop.chats.set('ordinary', { id: 'ordinary', title: 'Regular chat', exchanges: [] })
  desktop.remount()
  await screen.findByRole('button', { name: 'Earlier Codex' })
  const history = within(screen.getByRole('navigation', { name: 'Chat history' }))
  const list = within(history.getByRole('button', { name: 'Earlier Codex' }).closest('li')!)
  async function openMove() {
    await desktop.user.click(list.getByRole('button', { name: 'More options for Earlier Codex' }))
    await desktop.user.click(list.getByRole('button', { name: 'Move to Coding' }))
  }
  return { ...desktop, openMove, list }
}

test('moving a legacy chat requires a Coding project and confirmation and keeps unrelated Ask drafts', async () => {
  const { user, bridge, openMove, chats, codingChats } = await setup()
  await user.type(draft(), 'Unrelated draft')
  await openMove()
  expect(button('Move chat')).toBeDisabled()
  const select = await project()
  expect(within(select).queryByRole('option', { name: 'Private project' })).toBeNull()
  await user.selectOptions(select, 'destination')
  await user.click(button('Cancel'))
  expect(bridge.desktopChats.moveToCoding).not.toHaveBeenCalled()
  expect(chats.has('legacy')).toBe(true)
  await openMove()
  await user.selectOptions(await project(), 'destination')
  await user.click(button('Move chat'))
  expect(bridge.desktopChats.moveToCoding).toHaveBeenCalledExactlyOnceWith('legacy', 'destination')
  expect(chats.has('legacy')).toBe(false)
  expect(codingChats.get('legacy')).toMatchObject({ projectId: 'destination', accountKey: 'account-a' })
  expect(await screen.findByText('Saved reply')).toBeVisible()
  expect(bridge.desktopChats.load).toHaveBeenCalledWith('legacy', 'coding')
  await user.click(button('Ask Redstein'))
  expect(draft()).toHaveValue('Unrelated draft')
  expect(screen.queryByRole('button', { name: 'Earlier Codex' })).toBeNull()
  expect(bridge.desktopChats.delete).not.toHaveBeenCalled()
})

test('creating a destination does not move the active chat until confirmation and failed moves preserve it', async () => {
  const { user, bridge, chats, codingProjects } = await setup()
  await user.click(button('Earlier Codex'))
  const header = within(screen.getByRole('main'))
  await user.click(await header.findByRole('button', { name: 'More options for Earlier Codex' }))
  await user.click(header.getByRole('button', { name: 'Move to Coding' }))
  await user.selectOptions(await project(), 'new')
  expect(button('Create project')).toBeDisabled()
  await user.type(screen.getByRole('textbox', { name: 'Project name' }), '  Tools  ')
  await user.click(button('Create project'))
  expect(bridge.desktopChats.createProject).toHaveBeenCalledWith('Tools', 'coding')
  expect(bridge.desktopChats.moveToCoding).not.toHaveBeenCalled()
  const id = Array.from(codingProjects.keys()).find(key => codingProjects.get(key) === 'Tools')
  expect(await project()).toHaveValue(id)
  bridge.desktopChats.moveToCoding.mockResolvedValueOnce({ error: 'Destination unavailable' })
  await user.click(button('Move chat'))
  expect(await screen.findByRole('alert')).toHaveTextContent('Destination unavailable')
  expect(chats.has('legacy')).toBe(true)
  expect(await project()).toHaveValue(id)
  await user.click(button('Move chat'))
  expect(bridge.desktopChats.moveToCoding).toHaveBeenLastCalledWith('legacy', id)
  await user.click(button('Ask Redstein'))
  expect(screen.queryByText('Saved reply')).toBeNull()
  expect(screen.queryByRole('button', { name: 'Earlier Codex' })).toBeNull()
})

test('the move action protects a draft in the source chat and is absent from ordinary chats', async () => {
  const { user, bridge, openMove } = await setup()
  await user.click(button('More options for Regular chat'))
  expect(screen.queryByRole('button', { name: 'Move to Coding' })).toBeNull()
  await user.click(button('Earlier Codex'))
  await screen.findByText('Saved reply')
  await user.type(draft(), 'Keep this')
  await openMove()
  expect(await screen.findByText(/unsent draft/)).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Move chat' })).toBeNull()
  await user.click(button('Cancel'))
  expect(draft()).toHaveValue('Keep this')
  expect(bridge.desktopChats.moveToCoding).not.toHaveBeenCalled()
})

test.each(['chat', 'reply'])('switching workspaces clears the previous %s export target', async kind => {
  const { user, list } = await setup()
  if (kind === 'chat') {
    await user.click(list.getByRole('button', { name: 'More options for Earlier Codex' }))
    await user.click(list.getByRole('button', { name: 'Export chat' }))
  } else {
    await user.click(button('Earlier Codex'))
    await user.click(await screen.findByRole('button', { name: 'Export reply' }))
  }
  expect(screen.getByRole('dialog', { name: 'Export ' + kind })).toBeVisible()
  await user.click(button('Coding'))
  expect(screen.queryByRole('dialog')).toBeNull()
  await user.click(button('Ask Redstein'))
  expect(screen.queryByRole('dialog')).toBeNull()
})
