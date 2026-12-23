import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })

test.each([
  ['Finance', 'Overview'],
  ['Coding', 'What should we build?'],
])('opening %s from the rail preserves the chat draft on return', async (name, heading) => {
  const { user, bridge, requests, planRequests } = setupDesktop()
  await user.type(composer(), 'Find a flight')
  expect(screen.queryByRole('combobox', { name: 'Workspace' })).toBeNull()
  expect(screen.queryByRole('combobox', { name: 'Project' })).toBeNull()
  await user.click(button(name))
  expect(button(name)).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('heading', { name: heading })).toBeVisible()
  await user.click(button('Ask Redstein'))
  expect(composer()).toHaveValue('Find a flight')
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(requests).toHaveLength(0)
  expect(planRequests).toHaveLength(0)
})

test('Coding and Ask Redstein remember their sidebar visibility independently', async () => {
  const { user } = setupDesktop()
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

test('switching between drafts keeps each message and its attachments together', async () => {
  const { user, bridge } = setupDesktop()
  await user.type(composer(), 'Flights')
  await user.upload(screen.getByLabelText('Choose attachments'), new File(['Cebu'], 'plan.txt'))
  await screen.findByRole('button', { name: 'Remove plan.txt' })
  await user.click(button('New chat'))
  expect(composer()).toHaveValue('')
  await user.type(composer(), 'Hotels')
  await user.click(button('Draft · Flights'))
  expect(composer()).toHaveValue('Flights')
  expect(button('Remove plan.txt')).toBeVisible()
  await user.click(button('Draft · Hotels'))
  expect(composer()).toHaveValue('Hotels')
  expect(screen.queryByRole('button', { name: 'Remove plan.txt' })).toBeNull()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})
