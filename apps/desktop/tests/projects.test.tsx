import { act, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import type { Project } from '../src/bridge/projects'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
const dialog = (name: string) => within(screen.getByRole('dialog', { name }))
const chat = (name: string) => within(screen.getByRole('list')).queryByRole('button', { name })
const shoppingRow = () => within(button('More options for Shopping').closest('li')!)
const destinations = () => within(screen.getByRole('group', { name: 'Move to project' }))

async function setupProjects() {
  const desktop = setupDesktop()
  desktop.projects.set('trip', 'Travel')
  desktop.projects.set('work', 'Work')
  desktop.chats.set('plans', {
    id: 'plans', title: 'Itinerary', projectId: 'trip',
    exchanges: [{ id: 'first', question: 'Destination?', reply: 'Cebu', model: 'gpt-6.2-sol' }],
  })
  desktop.chats.set('report', { id: 'report', title: 'Report', projectId: 'work', exchanges: [] })
  desktop.chats.set('other', { id: 'other', title: 'Shopping', exchanges: [] })
  desktop.remount()
  await screen.findByRole('button', { name: 'Travel' })
  await screen.findByRole('button', { name: 'Shopping' })
  return desktop
}

test('creating a project scopes its first question and restores the conversation after restart', async () => {
  const { user, bridge, projects, requests, finish, remount } = setupDesktop()
  await user.click(await screen.findByRole('button', { name: 'New project' }))
  const create = dialog('New project')
  const submit = create.getByRole('button', { name: 'Create project' })
  expect(submit).toBeDisabled()
  await user.type(create.getByRole('textbox', { name: 'Project name' }), '  Travel  ')
  await user.click(submit)
  expect(bridge.desktopChats.createProject).toHaveBeenCalledWith('Travel')
  expect(await screen.findByRole('heading', { name: 'Travel' })).toBeVisible()
  expect(button('Travel')).toHaveAttribute('aria-pressed', 'true')
  const [id] = projects.keys()
  await user.type(composer(), 'Where to go?{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(bridge.desktopChats.save.mock.calls[0][6]).toBe(id)
  finish(0, 'Cebu')
  await waitFor(() => expect(bridge.desktopChats.save).toHaveBeenCalledTimes(2))
  remount()
  await user.click(await screen.findByRole('button', { name: 'Travel' }))
  await user.click(button('Where to go?'))
  expect(await screen.findByText('Cebu')).toBeVisible()
})

test.each(['before creation', 'after creation', 'before create confirmation', 'before rename', 'before deletion'])(
  'a delayed startup list captured %s preserves current projects and saved chat tools',
  async timing => {
    const { user, bridge, projects, chats, remount } = setupDesktop()
    projects.set('trip', 'Old')
    chats.set('plans', {
      id: 'plans', title: 'Itinerary', projectId: 'trip',
      exchanges: [{ id: 'first', question: 'Destination?', reply: 'Cebu', model: 'gpt-6.2-sol' }],
    })
    const snapshot = () => Array.from(projects, ([id, name]) => ({ id, name }))
    const initial = snapshot()
    let release!: (result: { projects: Project[] }) => void
    bridge.desktopChats.projects.mockReturnValueOnce(new Promise(resolve => { release = resolve }))
    let confirmCreation!: (project: Project) => void
    if (timing === 'before create confirmation') {
      bridge.desktopChats.createProject.mockReturnValueOnce(new Promise(resolve => { confirmCreation = resolve }))
    }
    remount()
    await screen.findByRole('button', { name: 'Itinerary' })
    await user.click(button('New project'))
    const create = dialog('New project')
    await user.type(create.getByRole('textbox', { name: 'Project name' }), 'New')
    await user.click(create.getByRole('button', { name: 'Create project' }))
    if (timing === 'before create confirmation') {
      const created = { id: 'new', name: 'New' }
      await act(async () => release({ projects: [...initial, created] }))
      expect(button('Old')).toBeVisible()
      await act(async () => confirmCreation(created))
    }
    await screen.findByRole('heading', { name: 'New' })
    const delayed = timing === 'before creation' ? initial : snapshot()
    if (timing === 'before rename') {
      await user.click(button('Project options for New'))
      await user.click(button('Rename project'))
      const rename = dialog('Rename project')
      await user.type(rename.getByRole('textbox', { name: 'Project name' }), '{End} trip')
      await user.click(rename.getByRole('button', { name: 'Save' }))
    } else if (timing === 'before deletion') {
      await user.click(button('Project options for New'))
      await user.click(button('Delete project'))
      await user.click(dialog('Delete project?').getByRole('button', { name: 'Delete project' }))
    }

    if (timing !== 'before create confirmation') await act(async () => release({ projects: delayed }))
    expect(button('Old')).toBeVisible()
    if (timing !== 'before deletion') {
      expect(button(timing === 'before rename' ? 'New trip' : 'New')).toHaveAttribute('aria-pressed', 'true')
    }
    if (timing === 'before rename' || timing === 'before deletion') {
      expect(screen.queryByRole('button', { name: 'New' })).toBeNull()
    }
    if (timing !== 'before deletion') await user.click(button('All projects'))
    await user.click(button('Itinerary'))
    await screen.findByText('Cebu')
    expect(button('Open canvas')).toBeVisible()
    expect(button('Project context')).toBeVisible()
  },
)

test('switching projects filters history and restores a separate unsent draft for each project', async () => {
  const { user, bridge } = await setupProjects()
  await user.type(composer(), 'General')
  await user.click(button('Travel'))
  expect(composer()).toHaveValue('')
  expect(chat('Itinerary')).toBeVisible()
  expect(chat('Report')).toBeNull()
  expect(chat('Shopping')).toBeNull()
  await user.type(composer(), 'Book flight')
  await user.click(button('Work'))
  expect(chat('Report')).toBeVisible()
  expect(chat('Itinerary')).toBeNull()
  expect(composer()).toHaveValue('')
  await user.type(composer(), 'Prepare slides')
  await user.click(button('Travel'))
  expect(composer()).toHaveValue('Book flight')
  await user.click(button('Work'))
  expect(composer()).toHaveValue('Prepare slides')
  await user.click(button('All projects'))
  expect(composer()).toHaveValue('General')
  expect(chat('Shopping')).toBeVisible()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('New chat opens a blank composer while both project drafts remain available in the sidebar', async () => {
  const { user, bridge, requests } = await setupProjects()
  await user.click(button('Travel'))
  await user.type(composer(), 'Flights')
  await user.upload(screen.getByLabelText('Choose attachments'), new File(['sample'], 'sample.txt'))
  await screen.findByRole('button', { name: 'Remove sample.txt' })

  await user.click(button('New chat'))
  expect(composer()).toHaveValue('')
  await user.type(composer(), 'Hotels')
  await user.click(button('New chat'))
  expect(composer()).toHaveValue('')
  expect(screen.queryByRole('button', { name: 'Remove sample.txt' })).toBeNull()
  expect(button('Travel')).toHaveAttribute('aria-pressed', 'true')

  await user.click(button('Draft · Flights'))
  expect(composer()).toHaveValue('Flights')
  expect(button('Remove sample.txt')).toBeVisible()
  await user.click(button('Draft · Hotels'))
  expect(composer()).toHaveValue('Hotels')
  expect(screen.queryByRole('button', { name: 'Remove sample.txt' })).toBeNull()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(requests).toHaveLength(0)
})

test('a background reply stays in its original project when another project is active', async () => {
  const { user, requests, finish, chats } = await setupProjects()
  await user.click(button('Travel'))
  await user.type(composer(), 'Flight options{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  await user.click(button('Work'))
  await user.type(composer(), 'My draft')
  finish(0, 'Ready')
  await waitFor(() => expect(chats.get(requests[0].chatId)?.exchanges[0].reply).toBe('Ready'))
  expect(chat('Flight options')).toBeNull()
  expect(composer()).toHaveValue('My draft')
  await user.click(button('Travel'))
  await user.click(button('Flight options'))
  expect(await screen.findByText('Ready')).toBeVisible()
})

test('moving an existing chat into a project and out again updates the filtered history', async () => {
  const { user, bridge } = await setupProjects()
  await user.click(button('More options for Shopping'))
  await user.hover(shoppingRow().getByRole('button', { name: 'Move to project' }))
  expect(destinations().queryByRole('button', { name: 'No project' })).toBeNull()
  expect(destinations().getByRole('button', { name: 'Work' })).toBeVisible()
  expect(destinations().getByRole('button', { name: 'New project' })).toBeVisible()
  expect(bridge.desktopChats.update).not.toHaveBeenCalled()
  await user.click(destinations().getByRole('button', { name: 'Travel' }))
  expect(bridge.desktopChats.update).toHaveBeenCalledWith('other', { projectId: 'trip' })
  expect(shoppingRow().queryByRole('group', { name: 'Chat actions' })).toBeNull()
  await user.click(button('Travel'))
  expect(chat('Shopping')).toBeVisible()
  await user.click(button('More options for Shopping'))
  await user.click(shoppingRow().getByRole('button', { name: 'Move to project' }))
  expect(destinations().getByRole('button', { name: 'Travel', pressed: true })).toBeVisible()
  await user.click(destinations().getByRole('button', { name: 'No project' }))
  expect(bridge.desktopChats.update).toHaveBeenCalledWith('other', { projectId: null })
  expect(chat('Shopping')).toBeNull()
  await user.click(button('All projects'))
  expect(chat('Shopping')).toBeVisible()
})

test('the project submenu supports keyboard navigation and dismissal without moving the chat', async () => {
  const { user, bridge } = await setupProjects()
  await user.click(button('More options for Shopping'))
  const trigger = shoppingRow().getByRole('button', { name: 'Move to project' })
  trigger.focus()
  await user.keyboard('{ArrowRight}')
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  expect(destinations().getByRole('button', { name: 'Travel' })).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(trigger).toHaveFocus()
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  expect(bridge.desktopChats.update).not.toHaveBeenCalled()
})

test('New project in a saved chat menu creates its first project and moves the selected chat', async () => {
  const { user, bridge, projects, chats, remount } = setupDesktop()
  chats.set('other', { id: 'other', title: 'Shopping', exchanges: [] })
  remount()
  await user.type(composer(), 'My draft')
  await user.click(await screen.findByRole('button', { name: 'More options for Shopping' }))
  await user.click(button('Move to project'))
  await user.click(destinations().getByRole('button', { name: 'New project' }))
  const create = dialog('New project')
  expect(bridge.desktopChats.update).not.toHaveBeenCalled()
  await user.type(create.getByRole('textbox', { name: 'Project name' }), 'Errands')
  await user.click(create.getByRole('button', { name: 'Create project' }))
  expect(bridge.desktopChats.createProject).toHaveBeenCalledWith('Errands')
  const [projectId] = projects.keys()
  await waitFor(() => expect(bridge.desktopChats.update).toHaveBeenCalledWith('other', { projectId }))
  expect(composer()).toHaveValue('My draft')
  expect(bridge.desktopChats.moveToCoding).not.toHaveBeenCalled()
})

test('renaming keeps membership and deleting a project preserves its chats', async () => {
  const { user, bridge, remount } = await setupProjects()
  await user.click(button('Project options for Travel'))
  await user.click(button('Rename project'))
  const rename = dialog('Rename project')
  const field = rename.getByRole('textbox', { name: 'Project name' })
  await user.clear(field)
  await user.type(field, 'Vacation')
  await user.click(rename.getByRole('button', { name: 'Save' }))
  expect(bridge.desktopChats.renameProject).toHaveBeenCalledWith('trip', 'Vacation')
  await user.click(button('Vacation'))
  expect(chat('Itinerary')).toBeVisible()
  await user.click(button('Project options for Vacation'))
  await user.click(button('Delete project'))
  await user.click(dialog('Delete project?').getByRole('button', { name: 'Delete project' }))
  expect(bridge.desktopChats.deleteProject).toHaveBeenCalledWith('trip')
  expect(bridge.desktopChats.delete).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Vacation' })).toBeNull()
  expect(chat('Itinerary')).toBeVisible()
  remount()
  await user.click(await screen.findByRole('button', { name: 'Itinerary' }))
  expect(await screen.findByText('Cebu')).toBeVisible()
})
