import { act, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const content = () => screen.getByRole('textbox', { name: 'Document content' })
const request = 'Write a project brief'
const body = '## Goal\n\nOpen a library.'
const reply = `# Library project\n\n${body}`
const original = { id: 'first', question: 'What is our goal?', reply: 'Open a library.', model: 'gpt-6.2-sol' }

async function startDraft() {
  const desktop = setupDesktop()
  desktop.projects.set('library', 'Library')
  desktop.chats.set('notes', {
    id: 'notes', title: 'Planning', projectId: 'library', exchanges: [{ ...original }],
  })
  desktop.remount()
  const { user, requests } = desktop
  await user.click(await screen.findByRole('button', { name: 'Library' }))
  await user.click(await screen.findByRole('button', { name: 'Planning' }))
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), request)
  await user.click(button('Draft in Canvas'))
  await waitFor(() => expect(requests).toHaveLength(1))
  return { ...desktop, api: desktop.bridge.desktopChats }
}

test('a project discussion becomes an editable draft and exports revisions independently of the chat', async ({ onTestFinished }) => {
  const { user, requests, finish, api, chats } = await startDraft()
  expect(requests[0]).toMatchObject({ chatId: 'notes', model: original.model })
  expect(requests[0].question).toContain(request)
  expect(requests[0].question).toMatch(/Markdown/i)
  expect(screen.queryByRole('textbox', { name: 'Document title' })).toBeNull()
  await act(async () => finish(0, reply))
  await waitFor(() => expect(content()).toHaveValue(body))
  expect(screen.getByRole('textbox', { name: 'Document title' })).toHaveValue('Library project')
  expect(api.createDocument).not.toHaveBeenCalled()
  await user.type(content(), ' By June.')
  const revised = `${body} By June.`
  const createObjectURL = vi.fn().mockReturnValue('blob:brief')
  vi.stubGlobal('URL', class extends URL { static createObjectURL = createObjectURL })
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  onTestFinished(() => { download.mockRestore() })
  await user.click(button('Export document'))
  await user.click(within(screen.getByRole('dialog', { name: 'Export document' })).getByRole('button', { name: 'Markdown .md' }))
  await waitFor(() => expect(download).toHaveBeenCalledOnce())
  const reader = new FileReader()
  reader.readAsText(createObjectURL.mock.calls[0][0])
  await waitFor(() => expect(reader.result).toBe(`# Library project\n\n${revised}\n`))
  expect(api.createDocument).not.toHaveBeenCalled()
  api.createDocument.mockResolvedValue({
    id: 'brief', title: 'Library project', content: revised, version: 1, updatedAt: '2026-12-20T10:00:00Z',
  })
  await user.click(button('Save document'))
  expect(api.createDocument).toHaveBeenCalledWith('library', 'Library project', revised)
  expect(chats.get('notes')?.exchanges).toEqual([
    original, expect.objectContaining({ question: requests[0].question, reply }),
  ])
  expect(requests).toHaveLength(1)
})

test('a local draft uses saved history and ignores a cancelled request even if it finishes late', async () => {
  const model = '4a6f1200-13c5-4051-b30b-d1db8d471e51'
  vi.stubGlobal('localModelLibrary', {
    runtimeStatus: async () => ({ phase: 'ready', id: model }),
    list: async () => ({ models: [{ id: model, name: 'Home', category: 'standard', status: 'available' }] }),
  })
  const { projects, chats, remount, user, bridge, planRequests } = setupDesktop()
  projects.set('library', 'Library')
  chats.set('notes', {
    id: 'notes', title: 'Planning', projectId: 'library', connection: 'llama-cpp', provider: 'llama.cpp', mode: 'chat', localOnly: false, model,
    exchanges: [{ ...original, model, connection: 'llama-cpp' }],
  })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Library' }))
  await user.click(await screen.findByRole('button', { name: 'Planning' }))
  const composer = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(composer, request)
  await waitFor(() => expect(button('Draft in Canvas')).toBeEnabled())
  await user.click(button('Draft in Canvas'))
  expect(bridge.askLlama).toHaveBeenCalledWith(expect.any(String), {
    model, chatId: 'notes', previousTurnId: original.id, connection: 'llama-cpp', prompt: expect.stringContaining(request),
  })
  await user.click(button('Stop response'))
  expect(composer).toHaveValue(request)
  await act(async () => planRequests[0].resolve({ reply: '# Cancelled\n\nIgnore this' }))
  expect(screen.queryByRole('textbox', { name: 'Document title' })).toBeNull()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await user.click(button('Draft in Canvas'))
  await act(async () => planRequests[1].resolve({ reply }))
  await waitFor(() => expect(content()).toHaveValue(body))
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

test('edits made while drafting keep priority over the generated document', async () => {
  const { user, finish, api, chats } = await startDraft()
  await user.click(button('Open canvas'))
  await user.type(content(), 'Keep these edits')
  await act(async () => finish(0, reply))
  await waitFor(() => expect(chats.get('notes')?.exchanges.at(-1)?.reply).toBe(reply))
  expect(content()).toHaveValue('Keep these edits')
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), request)
  expect(button('Draft in Canvas')).toBeDisabled()
  expect(api.createDocument).not.toHaveBeenCalled()
})

test('retrying a failed chat save opens the completed draft without sending again', async () => {
  const { user, finish, api, requests } = await startDraft()
  api.save.mockResolvedValueOnce({ error: 'Could not save' })
  await act(async () => finish(0, reply))
  const retry = await screen.findByRole('button', { name: 'Retry saving reply' })
  expect(screen.queryByRole('textbox', { name: 'Document title' })).toBeNull()
  await user.click(retry)
  await waitFor(() => expect(content()).toHaveValue(body))
  expect(requests).toHaveLength(1)
})
