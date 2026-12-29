import { act, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const content = () => screen.getByRole('textbox', { name: 'Document content' })
const request = 'Use canvas to write a project brief'
const body = '## Goal\n\nOpen a library.'
const reply = `# Library project\n\n${body}`
const original = { id: 'first', question: 'What is our goal?', reply: 'Open a library.', model: 'gpt-6.2-sol' }

async function startDraft(openCanvasFirst = false) {
  const desktop = setupDesktop()
  desktop.chats.set('notes', {
    id: 'notes', title: 'Planning', exchanges: [{ ...original }],
  })
  desktop.remount()
  const { user, requests } = desktop
  await user.click(await screen.findByRole('button', { name: 'Planning' }))
  const composer = screen.getByRole('textbox', { name: 'Message Redstein' })
  if (openCanvasFirst) await user.type(composer, 'Open a canvas{Enter}')
  await user.type(composer, request + '{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  return { ...desktop, api: desktop.bridge.desktopChats }
}

test('a chat discussion becomes an editable draft and exports revisions independently of the chat', async ({ onTestFinished }) => {
  const { user, requests, finish, api, chats } = await startDraft()
  expect(requests[0]).toMatchObject({ chatId: 'notes', model: original.model })
  expect(requests[0].question).toContain(request)
  expect(requests[0].question).toMatch(/Markdown/i)
  expect(screen.queryByRole('textbox', { name: 'Document title' })).toBeNull()
  await act(async () => finish(0, reply))
  await waitFor(() => expect(content()).toHaveValue(body))
  expect(screen.getByRole('textbox', { name: 'Document title' })).toHaveValue('Library project')
  expect(api.createCanvasDocument).not.toHaveBeenCalled()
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
  expect(api.createCanvasDocument).not.toHaveBeenCalled()
  api.createCanvasDocument.mockResolvedValue({
    id: 'brief', title: 'Library project', content: revised, version: 1, updatedAt: '2026-12-20T10:00:00Z',
  })
  await user.click(button('Save document'))
  expect(api.createCanvasDocument).toHaveBeenCalledWith('Library project', revised)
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
  const { chats, remount, user, bridge, planRequests } = setupDesktop()
  chats.set('notes', {
    id: 'notes', title: 'Planning', connection: 'llama-cpp', provider: 'llama.cpp', mode: 'chat', localOnly: false, model,
    exchanges: [{ ...original, model, connection: 'llama-cpp' }],
  })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Planning' }))
  const composer = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(composer, request)
  await waitFor(() => expect(button('Send message')).toBeEnabled())
  await user.click(button('Send message'))
  expect(bridge.askLlama).toHaveBeenCalledWith(expect.any(String), {
    model, chatId: 'notes', previousTurnId: original.id, connection: 'llama-cpp', prompt: expect.stringContaining(request),
  })
  await user.click(button('Stop response'))
  expect(composer).toHaveValue(request)
  await act(async () => planRequests[0].resolve({ reply: '# Cancelled\n\nIgnore this' }))
  expect(screen.queryByRole('textbox', { name: 'Document title' })).toBeNull()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await user.click(button('Send message'))
  await act(async () => planRequests[1].resolve({ reply }))
  await waitFor(() => expect(content()).toHaveValue(body))
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  await user.click(button('Insert into message'))
  expect(composer).toHaveValue(body)
  expect(planRequests).toHaveLength(2)
})

test('edits made while drafting keep priority over the generated document', async () => {
  const { user, finish, api, chats, requests } = await startDraft(true)
  await user.type(content(), 'Keep these edits')
  await act(async () => finish(0, reply))
  await waitFor(() => expect(chats.get('notes')?.exchanges.at(-1)?.reply).toBe(reply))
  expect(content()).toHaveValue('Keep these edits')
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), request + '{Enter}')
  expect(await screen.findByText(/Save or discard your Canvas edits before requesting/)).toBeVisible()
  expect(requests).toHaveLength(1)
  expect(api.createCanvasDocument).not.toHaveBeenCalled()
})

test.each(['', 'Separate message'])('Retry opens a failed API draft in Canvas and leaves "%s" in the composer', async replacement => {
  const { user, fail, finish, api, requests } = await startDraft()
  const composer = screen.getByRole('textbox', { name: 'Message Redstein' })
  await act(async () => fail(0, 'Interrupted'))
  expect(composer).toHaveValue(request)
  if (replacement) {
    await user.clear(composer)
    await user.type(composer, replacement)
  }
  await user.click(button('Retry'))
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1]).toMatchObject({ id: requests[0].id, question: requests[0].question })
  expect(api.save).toHaveBeenCalledOnce()
  await act(async () => finish(1, reply))
  await waitFor(() => expect(content()).toHaveValue(body))
  expect(composer).toHaveValue(replacement)
  expect(api.save).toHaveBeenCalledTimes(2)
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

test('a background draft opens only in the chat that requested it', async () => {
  const { user, finish, chats, requests } = await startDraft()
  await user.click(button('New chat'))
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Open a canvas{Enter}')
  await user.type(content(), 'Independent draft')
  await act(async () => finish(0, reply))
  await waitFor(() => expect(chats.get('notes')?.exchanges.at(-1)?.reply).toBe(reply))
  expect(content()).toHaveValue('Independent draft')
  await user.click(button('Planning'))
  await waitFor(() => expect(content()).toHaveValue(body))
  expect(requests).toHaveLength(1)
})
