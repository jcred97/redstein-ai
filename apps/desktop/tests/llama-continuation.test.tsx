import { act, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'
import { verifyLlamaChat } from '../src/chat/history/verifyLlamaChat'
import type { LlamaPreview, LoadedChat } from '../src/bridge/chat'

const model = '46536f78-9221-481d-a0ef-0f21dc825b27'
const first = { id: 'one', question: 'First', reply: 'First reply', model: 'older:7b', connection: 'ollama-uncensored' as const }
const last = { id: 'two', question: 'Second', reply: 'Second reply', model: 'other:latest', connection: 'ollama' as const }
const button = (name: string) => screen.getByRole('button', { name })
const trigger = 'Continue in llama.cpp'

async function source(coding: boolean) {
  const app = setupDesktop()
  const { bridge, user, remount } = app
  const history = coding ? app.codingChats : app.chats
  const projectId = coding ? 'app' : null
  const exchanges = [coding ? { ...first, connection: last.connection } : first, last]
  const localOnly = !coding
  app.codingProjects.set('app', 'Desktop')
  history.set('original', {
    id: 'original', projectId, title: 'Original thread', connection: 'ollama', provider: 'ollama',
    mode: 'chat', localOnly, exchanges,
  })
  const review = { token: 'review', sourceModel: last.model, targetName: 'Home', turnCount: 2, projectId, localOnly }
  bridge.desktopChats.previewLlama.mockResolvedValue(review)
  bridge.desktopChats.continueLlama.mockImplementation(async () => {
    const summary = {
      id: 'copy', title: 'llama.cpp · Original thread', projectId, model, provider: 'llama.cpp' as const,
      connection: 'llama-cpp' as const, localOnly, mode: 'chat' as const,
    }
    history.set('copy', { ...summary, exchanges: structuredClone(exchanges), model, inheritedThrough: last.id })
    return summary
  })
  vi.stubGlobal('localModelLibrary', {
    runtimeStatus: async () => ({ phase: 'ready', id: model }),
    list: async () => ({ models: [{ id: model, name: 'Home', category: 'standard', status: 'available' }] }),
  })
  remount()
  if (coding) await user.click(button('Coding'))
  await user.click(await screen.findByRole('button', { name: 'Original thread' }))
  await screen.findByText('Second reply')
  const draft = () => screen.getByRole('textbox', { name: coding ? 'Coding message' : 'Message Redstein' })
  await user.type(draft(), 'Private draft')
  return { ...app, draft, history, review }
}

test.each([false, true])('a verified copy opens without sending and keeps the source draft, Coding=%s', async coding => {
  const { user, bridge, history, draft, remount, repository } = await source(coding)
  if (coding) {
    repository.sources.mockResolvedValue({ paths: ['C:\\Demo'] })
    repository.list.mockResolvedValue({ entries: [{ name: 'app.ts', kind: 'file' }] })
    await user.click(button('Files'))
    await user.click(await screen.findByLabelText('Select app.ts'))
    await user.click(button('Attach selected files'))
    await user.click(button('Close files'))
  }
  await user.click(button(trigger))
  expect(bridge.desktopChats.previewLlama).toHaveBeenCalledWith('original', coding ? 'coding' : 'chat')
  const dialog = screen.getByRole('dialog')
  expect(dialog).toHaveTextContent('2 saved exchanges')
  expect(dialog).toHaveTextContent('other:latest → Home · Standard')
  expect(dialog).toHaveTextContent('current Ollama tag')
  expect(dialog).toHaveTextContent(coding ? 'Coding chat in Desktop' : 'local-only lock')
  expect(bridge.desktopChats.continueLlama).not.toHaveBeenCalled()
  await user.click(within(dialog).getByRole('button', { name: 'Create copy' }))
  expect(bridge.desktopChats.continueLlama).toHaveBeenCalledWith('review')
  expect(await screen.findByRole('button', { name: 'Select model, current model Home · llama.cpp' })).toBeDisabled()
  expect(screen.getByRole('log')).toHaveTextContent('Copied from Ollama · older:7b')
  expect(screen.getByRole('log')).toHaveTextContent('Copied from Ollama · other:latest')
  expect(screen.queryByRole('button', { name: trigger })).toBeNull()
  expect(screen.queryByLabelText('Attached files')).toBeNull()
  expect(draft()).toHaveValue('')
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.askOllama).not.toHaveBeenCalled()
  await user.click(button('Original thread'))
  expect(draft()).toHaveValue('Private draft')
  if (coding) expect(screen.getByLabelText('Attached files')).toHaveTextContent('app.ts')
  await user.click(button('llama.cpp · Original thread'))
  await screen.findByRole('button', { name: 'Select model, current model Home · llama.cpp' })
  bridge.askLlama.mockResolvedValue({ reply: 'New reply' })
  await user.type(draft(), 'Follow up{Enter}')
  await screen.findByText('New reply')
  expect(bridge.askLlama.mock.calls[0][1]).toEqual({ chatId: 'copy', model, connection: 'llama-cpp',
    previousTurnId: last.id, prompt: 'Follow up', ...(coding && { workspace: 'coding', projectId: 'app' }) })
  expect(screen.getByRole('log')).toHaveTextContent('Continued in llama.cpp')
  expect(history.get('original')?.exchanges).toHaveLength(2)
  expect(history.get('copy')?.exchanges).toHaveLength(3)
  remount()
  if (coding) await user.click(button('Coding'))
  await user.click(await screen.findByRole('button', { name: 'llama.cpp · Original thread' }))
  expect(await screen.findByText('New reply')).toBeVisible()
  expect(screen.getByRole('log')).toHaveTextContent('Copied from Ollama')
  expect(document.body).not.toHaveTextContent(model)
})

test('cancelling or unmounting discards the preview, including a delayed response', async () => {
  const { user, bridge, draft, remount, review } = await source(false)
  await user.click(button(trigger))
  await user.click(button('Cancel'))
  expect(bridge.desktopChats.cancelLlama).toHaveBeenCalledWith('review')
  expect(draft()).toHaveValue('Private draft')
  let finish!: (result: LlamaPreview) => void
  bridge.desktopChats.previewLlama.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  await user.click(button(trigger))
  expect(button('Create copy')).toBeDisabled()
  remount()
  await act(async () => finish({ ...review, token: 'late' }))
  expect(bridge.desktopChats.cancelLlama).toHaveBeenCalledWith('late')
  expect(bridge.desktopChats.continueLlama).not.toHaveBeenCalled()
})

test('a changed source rejects confirmation and preserves the draft and original history', async () => {
  const { user, bridge, draft, history } = await source(false)
  bridge.desktopChats.continueLlama.mockResolvedValue({ error: 'The weights changed. Review again.' })
  await user.click(button(trigger))
  await user.click(button('Create copy'))
  expect(await screen.findByRole('alert')).toHaveTextContent('The weights changed.')
  await user.click(button('Close'))
  expect(history.size).toBe(1)
  expect(draft()).toHaveValue('Private draft')
  expect(bridge.askLlama).not.toHaveBeenCalled()
})

test('the inherited history boundary, lock, source category and target model must match', () => {
  const chat: LoadedChat = { provider: 'llama.cpp', mode: 'chat', connection: 'llama-cpp', localOnly: true,
    model, inheritedThrough: last.id, exchanges: [first, last] }
  const valid = (overrides: Partial<LoadedChat>) => verifyLlamaChat({ ...chat, ...overrides }, undefined, 'chat')
  expect(valid({})).toBe(true)
  expect(valid({ inheritedThrough: undefined })).toBe(false)
  expect(valid({ inheritedThrough: 'missing' })).toBe(false)
  expect(valid({ inheritedThrough: first.id })).toBe(false)
  expect(valid({ localOnly: false })).toBe(false)
  expect(valid({ connection: 'llama-cpp-uncensored' })).toBe(false)
  expect(valid({ exchanges: [{ ...first, connection: 'openai-api' }, last] })).toBe(false)
  expect(valid({ exchanges: [first, last, { ...last, id: 'three', connection: 'llama-cpp' }] })).toBe(false)
  expect(verifyLlamaChat(chat, undefined, 'coding')).toBe(false)
})
