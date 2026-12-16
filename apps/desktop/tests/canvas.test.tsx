import { screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const title = () => screen.getByRole('textbox', { name: 'Document title' })
const content = () => screen.getByRole('textbox', { name: 'Document content' })
const composer = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message Redstein' })
const dialog = (name: string) => within(screen.getByRole('dialog', { name }))
const summary = { id: 'plan', title: 'Itinerary', updatedAt: '2026-12-16T10:00:00Z', version: 1 }
const saved = { ...summary, content: 'Visit Cebu' }

async function setupCanvas() {
  const desktop = setupDesktop()
  desktop.projects.set('trip', 'Travel')
  desktop.projects.set('work', 'Work')
  desktop.chats.set('notes', {
    id: 'notes', title: 'Trip notes', projectId: 'trip',
    exchanges: [{ id: 'first', question: 'Where?', reply: '**Cebu**', model: 'gpt-6.2-sol' }],
  })
  desktop.remount()
  await desktop.user.click(await screen.findByRole('button', { name: 'Travel' }))
  return { ...desktop, api: desktop.bridge.desktopChats }
}

test('project canvas creates a document, reopens it after restart and uses versions for edits and deletion', async () => {
  const { user, api, remount } = await setupCanvas()
  api.createDocument.mockResolvedValue(saved)
  api.document.mockResolvedValue(saved)
  api.saveDocument.mockResolvedValue({ ...saved, content: 'Visit Cebu City', version: 2 })
  api.deleteDocument.mockResolvedValue({ deleted: true })
  await user.click(button('Open canvas'))
  await user.clear(title())
  await user.type(title(), saved.title)
  await user.type(content(), saved.content)
  await user.click(button('Save document'))
  expect(api.createDocument).toHaveBeenCalledWith('trip', saved.title, saved.content)
  api.documents.mockResolvedValueOnce({ documents: [summary] })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Travel' }))
  await user.click(button('Open canvas'))
  await waitFor(() => expect(content()).toHaveValue(saved.content))
  expect(api.document).toHaveBeenCalledWith('trip', saved.id)
  await user.type(content(), ' City')
  await user.click(button('Save document'))
  expect(api.saveDocument).toHaveBeenCalledWith('trip', saved.id, saved.title, 'Visit Cebu City', 1)
  await user.click(button('Delete document'))
  expect(api.deleteDocument).not.toHaveBeenCalled()
  await user.click(dialog('Delete document?').getByRole('button', { name: 'Delete document' }))
  expect(api.deleteDocument).toHaveBeenCalledWith('trip', saved.id, 2)
  expect(content()).toHaveValue('')
})

test('an update conflict keeps edits intact and closing requires a decision', async () => {
  const { user, api } = await setupCanvas()
  api.documents.mockResolvedValue({ documents: [summary] })
  api.document.mockResolvedValue(saved)
  api.saveDocument.mockResolvedValue({ error: 'Document changed elsewhere.' })
  await user.click(button('Open canvas'))
  await waitFor(() => expect(content()).toHaveValue(saved.content))
  await user.type(content(), ' tomorrow')
  await user.keyboard('{Control>}s{/Control}')
  expect(await screen.findByRole('alert')).toHaveTextContent('Document changed elsewhere.')
  await user.click(button('Close canvas'))
  await user.click(dialog('Discard changes?').getByRole('button', { name: 'Cancel' }))
  expect(content()).toHaveValue('Visit Cebu tomorrow')
  expect(api.createDocument).not.toHaveBeenCalled()
})

test('starting a new document requires confirmation before discarding unsaved edits', async () => {
  const { user, api } = await setupCanvas()
  await user.click(button('Open canvas'))
  await user.type(content(), 'Unsaved')
  await user.click(button('New document'))
  await user.click(dialog('Discard changes?').getByRole('button', { name: 'Cancel' }))
  expect(content()).toHaveValue('Unsaved')
  await user.click(button('New document'))
  await user.click(dialog('Discard changes?').getByRole('button', { name: 'Discard changes' }))
  expect(content()).toHaveValue('')
  expect(api.createDocument).not.toHaveBeenCalled()
})

test('a reply opens as editable Markdown and can be inserted into an existing draft without sending', async () => {
  const { user, api, requests } = await setupCanvas()
  await user.click(button('Trip notes'))
  await user.type(composer(), 'Review')
  await user.click(await screen.findByRole('button', { name: 'Open reply in canvas' }))
  await waitFor(() => expect(content()).toHaveValue('**Cebu**'))
  await user.click(button('Preview'))
  await user.click(button('Edit'))
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  await user.click(button('Insert into message'))
  expect(button('Open canvas')).toBeVisible()
  expect(composer().value).toContain('Review')
  expect(composer().value).toContain('**Cebu**')
  expect(requests).toHaveLength(0)
  expect(api.save).not.toHaveBeenCalled()
})

test('a project keeps its unsaved canvas separate when switching projects', async () => {
  const { user } = await setupCanvas()
  await user.click(button('Open canvas'))
  await user.type(content(), 'Travel draft')
  await user.click(button('Work'))
  const open = () => screen.queryByRole('button', { name: 'Open canvas' })
  if (open()) await user.click(button('Open canvas'))
  expect(content()).toHaveValue('')
  await user.click(button('Travel'))
  if (open()) await user.click(button('Open canvas'))
  expect(content()).toHaveValue('Travel draft')
})
