import { act, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
const idle = () => waitFor(() => expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'false'))
const trigger = () => screen.findByRole('button', { name: /Select model, current model/ })
const llama = 'llama3.1:latest'
const qwen = 'hf.co/HauhauCS/Qwen3.6-35B-A3B-Uncensored-HauhauCS-Aggressive:Q4_K_M'

async function openLocal(uncensored = false) {
  vi.stubGlobal('listOllamaModels', async () => ({ models: [
    { name: llama, category: 'standard', size: 4_900_000_000 },
    { name: qwen, category: 'uncensored', size: 22_000_000_000 },
  ] }))
  const desktop = setupDesktop()
  await desktop.user.click(await trigger())
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  await desktop.user.click(menu.getByRole('button', { name: uncensored ? 'Uncensored' : 'Local' }))
  await desktop.user.click(await menu.findByRole('button', { name: uncensored ? /Qwen 3.6/ : 'Llama 3.1' }))
  return desktop
}

test.each([false, true])('local chat streams and reopens with the latest saved turn, uncensored=%s', async uncensored => {
  const { user, bridge, planRequests, emitPlan, remount, chats } = await openLocal(uncensored)
  const model = uncensored ? qwen : llama
  const connection = uncensored ? 'ollama-uncensored' : 'ollama'
  await user.type(composer(), 'Remember orange{Enter}')
  const first = planRequests[0]
  const chatId = bridge.askOllama.mock.calls[0][1].chatId
  expect(bridge.askOllama).toHaveBeenCalledWith(first.id, { chatId, model, connection, prompt: 'Remember orange' })
  expect(await trigger()).toBeDisabled()
  act(() => emitPlan(0, 'Noted'))
  await waitFor(() => expect(screen.getByRole('log')).toHaveTextContent('Noted'))
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  await act(async () => first.resolve({ reply: 'Noted.', outputTokens: 12, generationNs: 500_000_000 }))
  await idle()
  expect(screen.getByLabelText('Reply statistics')).toHaveTextContent(/^24 tokens\/s · 12 output tokens · .* to first token · .* total$/)
  expect(bridge.desktopChats.save).toHaveBeenCalledWith(chatId, first.id, 'Remember orange', 'Noted.', model,
    undefined, undefined, { connection })
  expect(chats.get(chatId)).toMatchObject({ provider: 'ollama', connection })
  localStorage.setItem('chat.connection', 'openai-api')
  remount()
  await user.click(await screen.findByRole('button', { name: 'Remember orange' }))
  expect(await trigger()).toHaveAttribute('title', model)
  expect(screen.getByRole('log')).toHaveTextContent('Noted.')
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  await user.type(composer(), 'Which color?{Enter}')
  const second = planRequests[1]
  expect(bridge.askOllama).toHaveBeenLastCalledWith(second.id, {
    chatId, connection, model, previousTurnId: first.id, prompt: 'Which color?',
  })
  await act(async () => second.resolve({ reply: 'Orange.', outputTokens: 3 }))
  await idle()
  expect(screen.getByLabelText('Reply statistics')).toHaveTextContent(/^3 output tokens · <?[\d.]+ s total$/)
  expect(chats.get(chatId)?.exchanges.map(turn => turn.reply)).toEqual(['Noted.', 'Orange.'])
  expect(bridge.desktopChats.generateTitle).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

test('a stopped local stream stays in memory and a failed follow-up restores its draft without fallback', async () => {
  const { user, bridge, planRequests, emitPlan } = await openLocal()
  await user.type(composer(), 'First{Enter}')
  act(() => emitPlan(0, 'Partial'))
  await waitFor(() => expect(screen.getByRole('log')).toHaveTextContent('Partial'))
  await user.click(screen.getByRole('button', { name: 'Stop response' }))
  expect(bridge.stopRedstein).toHaveBeenCalledWith(planRequests[0].id)
  await act(async () => planRequests[0].resolve({ reply: 'Late reply' }))
  expect(screen.getByRole('log')).not.toHaveTextContent('Late reply')
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  await user.type(composer(), 'Second{Enter}')
  expect(bridge.askOllama.mock.calls[1][1].previousTurnId).toBeUndefined()
  await act(async () => planRequests[1].resolve({ error: 'Ollama is offline.' }))
  expect(composer()).toHaveValue('Second')
  expect(screen.getByText('Ollama is offline.')).toBeVisible()
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

test('retrying an unsaved local reply keeps its route without sending twice', async () => {
  const { user, bridge, planRequests, chats } = await openLocal(true)
  bridge.desktopChats.save.mockResolvedValueOnce({ error: 'Could not save.' })
  await user.type(composer(), 'Hello{Enter}')
  await act(async () => planRequests[0].resolve({ reply: 'Hi' }))
  await idle()
  await user.click(await screen.findByRole('button', { name: 'Retry saving reply' }))
  await waitFor(() => expect(chats.size).toBe(1))
  expect(bridge.askOllama).toHaveBeenCalledTimes(1)
  expect(bridge.desktopChats.save.mock.calls[1]).toEqual(bridge.desktopChats.save.mock.calls[0])
})

async function pick(user: ReturnType<typeof setupDesktop>['user'], tab: string, name: string | RegExp) {
  await user.click(await screen.findByRole('button', { name: /Select model/ }))
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  await user.click(within(menu.getByRole('group', { name: 'AI providers' })).getByRole('button', { name: tab }))
  if (tab === 'ChatGPT') await user.click(menu.getByRole('button', { name: 'API' }))
  await user.click(await menu.findByRole('button', { name }))
}

test('standard local and API exchanges continue the same chat until a modified model is used', async () => {
  const { user, bridge, planRequests, requests, finish, chats } = await openLocal()
  await user.type(composer(), 'First{Enter}')
  await act(async () => planRequests[0].resolve({ reply: 'One' }))
  await idle()
  await pick(user, 'Uncensored', /Qwen 3.6/)
  await pick(user, 'ChatGPT', 'GPT-6.2 Sol')
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
  await user.type(composer(), 'Second{Enter}')
  const { chatId, id } = requests[0]
  expect(bridge.desktopChats.save.mock.calls[1][7]).toMatchObject({
    connection: 'openai-api', previousTurnId: planRequests[0].id,
  })
  await act(async () => finish(0, 'Two'))
  await idle()
  await pick(user, 'Local', 'Llama 3.1')
  await user.type(composer(), 'Third{Enter}')
  expect(bridge.askOllama.mock.calls[1][1]).toMatchObject({ chatId, previousTurnId: id })
  await act(async () => planRequests[1].resolve({ reply: 'Three' }))
  await idle()
  expect(chats.get(chatId)?.exchanges.map(turn => turn.connection)).toEqual(['ollama', 'openai-api', 'ollama'])
  expect(screen.getByRole('log')).toHaveTextContent('Model changed from Llama 3.1 to GPT-6.2 Sol.')
})

test('stopping an uncensored turn locks the saved cloud chat across restart and a standard local follow-up', async () => {
  const { user, bridge, requests, finish, planRequests, remount } = await openLocal()
  await pick(user, 'ChatGPT', 'GPT-6.2 Sol')
  await user.type(composer(), 'Original{Enter}')
  await act(async () => finish(0, 'Cloud'))
  await idle()
  await pick(user, 'Uncensored', /Qwen 3.6/)
  await user.type(composer(), 'Private{Enter}')
  expect(bridge.desktopChats.lockLocal).toHaveBeenCalledWith(requests[0].chatId, requests[0].id)
  expect(bridge.desktopChats.lockLocal.mock.invocationCallOrder[0]).toBeLessThan(bridge.askOllama.mock.invocationCallOrder[0])
  await user.click(screen.getByRole('button', { name: 'Stop response' }))
  remount()
  await user.click(await screen.findByRole('button', { name: 'Original' }))
  await pick(user, 'Local', 'Llama 3.1')
  await user.type(composer(), 'Continue{Enter}')
  expect(bridge.askOllama.mock.calls[1][1].previousTurnId).toBe(requests[0].id)
  await act(async () => planRequests[1].resolve({ reply: 'Local' }))
  await idle()
  await user.click(await trigger())
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  await user.click(within(menu.getByRole('group', { name: 'AI providers' })).getByRole('button', { name: 'ChatGPT' }))
  expect(menu.getByText(/local only/i)).toBeVisible()
  expect(menu.queryByRole('button', { name: 'GPT-6.2 Sol' })).toBeNull()
  expect(bridge.askRedstein).toHaveBeenCalledTimes(1)
})

test('ChatGPT retains the linked account and history across a standard local turn and restart', async () => {
  vi.stubGlobal('chatGPTSignIn', { account: async () => ({ planAccess: true }) })
  vi.stubGlobal('chatGPTModelPreference', {
    read: async () => ({ accountKey: 'account-a', model: 'plan' }), save: async () => ({ ok: true }),
  })
  vi.stubGlobal('listChatGPTModels', async () => ({ models: [{ slug: 'plan', displayName: 'Plan model' }] }))
  const { user, bridge, planRequests, remount } = await openLocal()
  async function pickPlan() {
    await user.click(await trigger())
    const menu = within(screen.getByRole('group', { name: 'Select model' }))
    await user.click(within(menu.getByRole('group', { name: 'AI providers' })).getByRole('button', { name: 'ChatGPT' }))
    await user.click(within(menu.getByRole('group', { name: 'ChatGPT connection' })).getByRole('button', { name: 'ChatGPT' }))
    await user.click(await menu.findByRole('button', { name: 'Plan model' }))
  }
  await pickPlan()
  await user.type(composer(), 'Start here{Enter}')
  await act(async () => planRequests[0].resolve({ reply: 'One' }))
  await idle()
  await pick(user, 'Local', 'Llama 3.1')
  await user.type(composer(), 'Second{Enter}')
  expect(bridge.askOllama.mock.calls[0][1].previousTurnId).toBe(planRequests[0].id)
  await act(async () => planRequests[1].resolve({ reply: 'Two' }))
  await idle()
  remount()
  await user.click(await screen.findByRole('button', { name: 'Start here' }))
  await pickPlan()
  await user.type(composer(), 'Third{Enter}')
  expect(bridge.askChatGPT.mock.calls[1][1]).toMatchObject({
    accountKey: 'account-a', previousTurnId: planRequests[1].id, chatId: bridge.askChatGPT.mock.calls[0][1].chatId,
  })
  await act(async () => planRequests[2].resolve({ reply: 'Three' }))
  await idle()
})

test('an unconfirmed lock preserves the draft and prevents inference', async () => {
  const { user, bridge } = await openLocal(true)
  bridge.desktopChats.lockLocal.mockResolvedValueOnce({ error: 'Lock failed' })
  await user.type(composer(), 'Keep me{Enter}')
  expect(await screen.findByText('Lock failed')).toBeVisible()
  expect(composer()).toHaveValue('Keep me')
  expect(bridge.askOllama).not.toHaveBeenCalled()
})
