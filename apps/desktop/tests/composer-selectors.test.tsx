import { screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
const project = () => screen.getByRole('combobox', { name: 'Project' })
const workspace = () => screen.getByRole('combobox', { name: 'Workspace' })

async function setupSelectors() {
  const desktop = setupDesktop()
  desktop.projects.set('trip', 'Travel')
  desktop.projects.set('work', 'Work')
  desktop.chats.set('plans', {
    id: 'plans', title: 'Itinerary', projectId: 'trip',
    exchanges: [{ id: 'first', question: 'Destination?', reply: 'Cebu', model: 'gpt-6.2-sol' }],
  })
  desktop.remount()
  await screen.findByRole('button', { name: 'Travel' })
  await screen.findByRole('button', { name: 'Itinerary' })
  return { ...desktop, api: desktop.bridge.desktopChats }
}

test.each([
  ['Finance', 'Overview'],
  ['Coding', 'What should we build?'],
])('the workspace selector opens %s and preserves the project draft on return', async (name, heading) => {
  const { user, api, requests, planRequests } = await setupSelectors()
  await user.click(button('Travel'))
  await user.type(composer(), 'Find a flight')
  expect(workspace()).toHaveValue('chat')
  await user.selectOptions(workspace(), name.toLowerCase())
  expect(button(name)).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('heading', { name: heading })).toBeVisible()
  await user.click(button('Ask Redstein'))
  expect(workspace()).toHaveValue('chat')
  expect(project()).toHaveValue('trip')
  expect(composer()).toHaveValue('Find a flight')
  expect(api.save).not.toHaveBeenCalled()
  expect(requests).toHaveLength(0)
  expect(planRequests).toHaveLength(0)
})

test('Coding and Ask Redstein remember their sidebar visibility independently', async () => {
  const { user } = await setupSelectors()
  await user.click(button('Collapse chat sidebar'))
  await user.click(button('Coding'))
  const sidebar = within(screen.getByRole('navigation', { name: 'Coding sidebar' }))
  expect(sidebar.queryByText('Coding')).toBeNull()
  expect(sidebar.queryByRole('button', { name: 'New chat' })).toBeNull()
  expect(sidebar.queryByRole('combobox')).toBeNull()
  expect(sidebar.queryByRole('button', { name: 'Search chats' })).toBeNull()
  expect(sidebar.getByText('Projects')).toBeVisible()
  expect(sidebar.getByRole('button', { name: 'Search projects' })).toBeEnabled()
  expect(sidebar.getByRole('button', { name: 'New project' })).toBeEnabled()
  expect(button('Collapse coding sidebar')).toHaveAttribute('aria-expanded', 'true')
  await user.click(button('Collapse coding sidebar'))
  await user.click(button('Ask Redstein'))
  await user.click(button('Expand chat sidebar'))
  await user.click(button('Coding'))
  expect(button('Expand coding sidebar')).toHaveAttribute('aria-expanded', 'false')
  await user.click(button('Expand coding sidebar'))
  expect(button('Collapse coding sidebar')).toHaveAttribute('aria-expanded', 'true')
})

async function restoreTravelDraft(otherDraft?: string) {
  const desktop = await setupSelectors()
  const { user } = desktop
  await user.click(button('Travel'))
  await user.type(composer(), 'Flights')
  if (otherDraft) {
    await user.click(button('New chat'))
    await user.type(composer(), otherDraft)
  }
  await user.click(button('All projects'))
  await user.click(button('Draft · Flights'))
  expect(composer()).toHaveValue('Flights')
  expect(project()).toHaveValue('trip')
  return desktop
}

test('clearing a restored draft keeps its project through the first save in All projects', async () => {
  const { user, api, requests } = await restoreTravelDraft()
  await user.clear(composer())
  expect(project()).toHaveValue('trip')
  expect(button('Travel')).toHaveAttribute('aria-pressed', 'false')
  await user.type(composer(), 'Hotels')
  expect(project()).toHaveValue('trip')
  expect(api.save).not.toHaveBeenCalled()
  await user.click(button('Send message'))
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0].question).toBe('Hotels')
  expect(api.save.mock.calls[0][6]).toBe('trip')
})

test.each([
  ['Work', 'work'],
  ['No project', ''],
])('a cleared draft respects an explicit switch to %s', async (name, destination) => {
  const { user, api, requests } = await restoreTravelDraft()
  await user.clear(composer())
  await user.selectOptions(project(), destination)
  expect(project()).toHaveDisplayValue(name)
  await user.type(composer(), 'Hotels{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(api.save.mock.calls[0][6]).toBe(destination || undefined)
  expect(api.update).not.toHaveBeenCalled()
})

test('a cleared draft keeps its project across workspaces without hiding another project draft', async () => {
  const { user, api } = await restoreTravelDraft('Hotels')
  await user.clear(composer())
  await user.click(button('My desk'))
  await user.click(button('Ask Redstein'))
  expect(project()).toHaveValue('trip')
  expect(composer()).toHaveValue('')
  await user.click(button('New chat'))
  expect(project()).toHaveValue('')
  await user.click(button('Travel'))
  expect(composer()).toHaveValue('Hotels')
  expect(api.save).not.toHaveBeenCalled()
})

test('choosing a project keeps the current text and files alongside the destination draft', async () => {
  const { user, api, requests, finish } = await setupSelectors()
  await user.click(button('Travel'))
  await user.type(composer(), 'Existing draft')
  await user.click(button('Work'))
  await user.type(composer(), 'Flight options')
  await user.upload(screen.getByLabelText('Choose attachments'), new File(['Cebu'], 'plan.txt'))
  await screen.findByText('plan.txt')
  await user.selectOptions(project(), 'trip')
  expect(project()).toHaveValue('trip')
  expect(composer()).toHaveValue('Flight options')
  expect(button('Remove plan.txt')).toBeVisible()
  expect(api.update).not.toHaveBeenCalled()
  expect(api.save).not.toHaveBeenCalled()
  await user.click(button('Send message'))
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(api.save.mock.calls[0][6]).toBe('trip')
  expect(api.save.mock.calls[0][5]?.[0].name).toBe('plan.txt')
  expect(project()).toBeDisabled()
  finish(0, 'Done')
  await waitFor(() => expect(project()).toBeEnabled())
  await user.click(button('New chat'))
  expect(composer()).toHaveValue('')
  expect(project()).toHaveValue('trip')
  await user.click(button('Draft · Existing draft'))
  expect(composer()).toHaveValue('Existing draft')
})

test('creating a project from the composer assigns the existing draft without sending it', async () => {
  const { user, projects, requests } = setupDesktop()
  await user.type(composer(), 'Review plans')
  await user.selectOptions(project(), 'new')
  await user.type(screen.getByRole('textbox', { name: 'Project name' }), 'Remodel')
  await user.click(button('Create project'))
  expect(project()).toHaveDisplayValue('Remodel')
  expect(projects.size).toBe(1)
  expect(composer()).toHaveValue('Review plans')
  expect(requests).toHaveLength(0)
})

test('moving a saved chat updates its project and context without sending or changing the draft', async () => {
  const { user, api, requests } = await setupSelectors()
  await user.click(button('Itinerary'))
  await screen.findByText('Cebu')
  expect(project()).toHaveValue('trip')
  await user.type(composer(), 'Follow up')
  await user.selectOptions(project(), 'work')
  expect(api.update).toHaveBeenCalledWith('plans', { projectId: 'work' })
  await waitFor(() => expect(api.projectContext).toHaveBeenCalledWith('work'))
  expect(project()).toHaveValue('work')
  expect(composer()).toHaveValue('Follow up')
  await user.selectOptions(project(), '')
  expect(api.update).toHaveBeenCalledWith('plans', { projectId: null })
  expect(project()).toHaveValue('')
  expect(screen.queryByRole('button', { name: 'Project context' })).toBeNull()
  expect(screen.getByText('Cebu')).toBeVisible()
  expect(api.save).not.toHaveBeenCalled()
  expect(requests).toHaveLength(0)
})

test('a failed move keeps the original project and leaves the destination context unopened', async () => {
  const { user, api } = await setupSelectors()
  await user.click(button('Itinerary'))
  await screen.findByText('Cebu')
  api.update.mockResolvedValueOnce({ error: 'Could not move this chat.' })
  await user.selectOptions(project(), 'work')
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not move this chat.')
  expect(project()).toHaveValue('trip')
  expect(api.projectContext).not.toHaveBeenCalledWith('work')
})
