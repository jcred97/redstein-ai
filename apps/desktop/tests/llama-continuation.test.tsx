import { screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'
import { verifyLlamaChat } from '../src/chat/history/verifyLlamaChat'
import type { LoadedChat } from '../src/bridge/chat'

const model = '46536f78-9221-481d-a0ef-0f21dc825b27'
const first = { id: 'one', question: 'First', reply: 'First reply', model: 'older:7b', connection: 'ollama-uncensored' as const }
const last = { id: 'two', question: 'Second', reply: 'Second reply', model: 'other:latest', connection: 'ollama' as const }
const button = (name: string) => screen.getByRole('button', { name })
const trigger = 'Continue in llama.cpp'

async function source(coding: boolean) {
  const app = setupDesktop()
  const { user, remount } = app
  const history = coding ? app.codingChats : app.chats
  const projectId = coding ? 'app' : null
  const exchanges = [coding ? { ...first, connection: last.connection } : first, last]
  const localOnly = !coding
  app.codingProjects.set('app', 'Desktop')
  history.set('original', {
    id: 'original', projectId, title: 'Original thread', connection: 'ollama', provider: 'ollama',
    mode: 'chat', localOnly, exchanges,
  })
  history.set('copy', {
    id: 'copy', title: 'llama.cpp · Original thread', projectId, model, provider: 'llama.cpp',
    connection: 'llama-cpp', localOnly, mode: 'chat', exchanges: structuredClone(exchanges), inheritedThrough: last.id,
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
  return { ...app, draft, history }
}

test.each([false, true])('legacy chats are read-only and existing copies remain usable, Coding=%s', async coding => {
  const { user, bridge, history, draft, remount } = await source(coding)
  expect(screen.getByRole('log')).toHaveTextContent('Ollama · other:latest · Standard')
  expect(screen.getByText(/This saved chat is read-only/)).toBeVisible()
  expect(screen.queryByRole('textbox', { name: coding ? 'Coding message' : 'Message Redstein' })).toBeNull()
  expect(screen.queryByRole('button', { name: trigger })).toBeNull()
  expect(screen.queryByRole('button', { name: /Select model/ })).toBeNull()
  await user.click(button('llama.cpp · Original thread'))
  const picker = await screen.findByRole('button', { name: 'Select model, current model Home' })
  if (coding) expect(picker).toBeDisabled()
  else expect(picker).toBeEnabled()
  expect(screen.getByRole('log')).toHaveTextContent('Copied from Ollama · older:7b')
  expect(screen.getByRole('log')).toHaveTextContent('Copied from Ollama · other:latest')
  expect(screen.queryByRole('button', { name: trigger })).toBeNull()
  expect(screen.queryByLabelText('Attached files')).toBeNull()
  expect(draft()).toHaveValue('')
  expect(bridge.askLlama).not.toHaveBeenCalled()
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

test('a mixed Ask chat ending on API keeps its saved connection and historical labels', async () => {
  const { user, chats, remount, requests, bridge } = setupDesktop()
  chats.set('mixed', {
    id: 'mixed', title: 'Mixed history', connection: 'openai-api', provider: 'openai', mode: 'chat',
    exchanges: [last, { id: 'three', question: 'Third', reply: 'Third reply', model: 'gpt-6.2-sol', connection: 'openai-api' }],
  })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Mixed history' }))
  await screen.findByText('Third reply')
  expect(screen.getByRole('log')).toHaveTextContent('Ollama · other:latest · Standard')
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Continue{Enter}')
  expect(requests[0]).toMatchObject({ chatId: 'mixed', question: 'Continue', model: 'gpt-6.2-sol' })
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
