import { screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const heading = (name: string) => screen.getByRole('heading', { name })

async function setup() {
  const desktop = setupDesktop()
  const { user, codingProjects, codingChats } = desktop
  codingProjects.set('app', 'Redstein')
  codingProjects.set('api', 'Backend')
  codingChats.set('first', { id: 'first', projectId: 'app', title: 'First', exchanges: [] })
  codingChats.set('second', { id: 'second', projectId: 'app', title: 'Second', exchanges: [] })
  codingChats.set('other', { id: 'other', projectId: 'api', title: 'Other', exchanges: [] })
  await user.click(button('Coding'))
  async function choose(name: string, project = 'Redstein') {
    await user.click(button('Project options for ' + project))
    const menu = within(screen.getByRole('group', { name: 'Project actions' }))
    await user.click(menu.getByRole('button', { name }))
  }
  return { ...desktop, choose }
}

test('a pinned project stays first after a settings edit and a workspace switch, then unpins', async () => {
  const { user, choose, repository } = await setup()
  await choose('Pin project')
  expect(repository.read).not.toHaveBeenCalled()
  expect(repository.organize).toHaveBeenCalledWith('app', { pinned: true })
  expect(heading('Pinned')).toBeVisible()
  expect(button('Redstein').compareDocumentPosition(button('Backend')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  await choose('Local project settings')
  await user.type(screen.getByLabelText('Project name'), ' UI')
  await user.click(button('Save'))
  expect(heading('Pinned')).toBeVisible()
  await user.click(button('Ask Redstein'))
  await user.click(button('Coding'))
  expect(heading('Pinned')).toBeVisible()
  await choose('Unpin project', 'Redstein UI')
  expect(screen.queryByRole('heading', { name: 'Pinned' })).toBeNull()
})

test('move to a new section, reuse it, then unlink a project without switching the draft', async () => {
  const { user, choose, repository } = await setup()
  await user.click(button('Backend'))
  const draft = screen.getByRole('textbox', { name: 'Coding message' })
  await user.type(draft, 'Keep me')
  await choose('Move to section')
  await user.click(button('New section'))
  await user.type(screen.getByLabelText('Section name'), ' Clients ')
  await user.click(button('Create and move'))
  expect(heading('Clients')).toBeVisible()
  expect(repository.organize).toHaveBeenCalledWith('app', { section: 'Clients' })
  await choose('Move to section', 'Backend')
  await user.click(button('Clients'))
  expect(repository.organize).toHaveBeenCalledWith('api', { section: 'Clients' })
  await choose('Move to section')
  await user.click(button('No section'))
  expect(repository.organize).toHaveBeenLastCalledWith('app', { section: null })
  expect(heading('Clients')).toBeVisible()
  expect(draft).toHaveValue('Keep me')
  expect(button('Choose project')).toHaveTextContent('Backend')
})

test('archiving asks first, preserves drafts and leaves other projects untouched', async () => {
  const { user, choose, repository, codingChats } = await setup()
  await user.click(button('Redstein'))
  const draft = screen.getByRole('textbox', { name: 'Coding message' })
  await user.type(draft, 'Draft')
  await choose('Archive chats')
  await user.click(button('Cancel'))
  expect(repository.archiveChats).not.toHaveBeenCalled()
  await choose('Archive chats')
  await user.click(button('Archive chats'))
  expect(repository.archiveChats).toHaveBeenCalledWith('app')
  expect(screen.queryByRole('button', { name: 'First' })).toBeNull()
  expect(button('Other')).toBeVisible()
  expect(codingChats.get('other')?.archived).toBeFalsy()
  expect(draft).toHaveValue('Draft')
  await user.click(button('Search projects'))
  await user.selectOptions(screen.getByLabelText('Search in'), 'archived')
  expect(button('First')).toBeVisible()
  expect(button('Second')).toBeVisible()
})

test('direct project removal opens confirmation and keeps a project if the backend rejects it', async () => {
  const { user, choose, repository } = await setup()
  await choose('Remove project')
  expect(screen.getByRole('dialog', { name: 'Remove local project?' })).toBeVisible()
  await user.click(button('Cancel'))
  expect(repository.remove).not.toHaveBeenCalled()
  expect(screen.queryByRole('dialog')).toBeNull()
  await choose('Remove project')
  repository.remove.mockResolvedValueOnce({ error: 'This project contains chats.' })
  await user.click(button('Remove project'))
  expect(screen.getByRole('alert')).toHaveTextContent('contains chats')
  await user.click(button('Cancel'))
  expect(button('Redstein')).toBeVisible()
})
