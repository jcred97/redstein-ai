import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const accountKey = 'account-a'
const chatModel = { slug: 'shared', displayName: 'Direct model', reasoningEfforts: ['medium', 'high'] }
const codexModel = { id: 'catalog-entry', model: 'shared', displayName: 'Coding model' }
const catalog = { status: 'success' as const, models: [codexModel] }

function setupModes() {
  const saveChat = vi.fn().mockResolvedValue({ ok: true })
  const saveCodex = vi.fn().mockResolvedValue({ ok: true })
  const list = vi.fn<Window['listCodexModels']>().mockResolvedValue(catalog)
  vi.stubGlobal('chatGPTSignIn', { account: async () => ({ name: null, email: null, planAccess: true }) })
  vi.stubGlobal('listChatGPTModels', async () => ({ models: [chatModel] }))
  vi.stubGlobal('listCodexModels', list)
  vi.stubGlobal('chatGPTModelPreference', {
    read: async () => ({ accountKey, model: 'shared', efforts: { shared: 'high' } }), save: saveChat,
  })
  vi.stubGlobal('codexModelPreference', {
    read: async () => ({ accountKey, model: null }), save: saveCodex,
  })
  return { ...setupDesktop(), list, saveChat, saveCodex }
}

async function openChatGPT() {
  const desktop = setupModes()
  const draft = screen.getByRole('textbox', { name: 'Message Redstein' })
  await desktop.user.type(draft, 'Keep this draft')
  const trigger = await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ })
  await desktop.user.click(trigger)
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(menu.queryByRole('button', { name: 'Codex' })).toBeNull()
  await desktop.user.click(menu.getByRole('button', { name: 'ChatGPT' }))
  expect(await menu.findByRole('button', { name: 'Direct model' })).toBeEnabled()
  expect(menu.getByRole('button', { name: 'Chat', pressed: true })).toBeVisible()
  expect(desktop.list).not.toHaveBeenCalled()
  return { ...desktop, trigger, draft, menu }
}

test('a Codex draft cannot send through ChatGPT or the API and can switch back to Chat with its own effort', async () => {
  const { user, trigger, draft, menu, bridge, saveChat, saveCodex } = await openChatGPT()
  await user.click(menu.getByRole('button', { name: 'Codex' }))
  await user.click(await menu.findByRole('button', { name: 'Coding model' }))
  expect(saveCodex).toHaveBeenCalledWith(accountKey, 'shared')
  expect(saveChat).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Chat connection')).toHaveTextContent('ChatGPT · Codex')
  expect(screen.getByText(/Codex messages aren’t available yet/)).toBeVisible()
  expect(trigger).toHaveAccessibleName('Select model, current model Coding model')
  expect(screen.queryByRole('button', { name: /Intelligence level/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  await user.type(draft, '{Enter}')
  fireEvent.submit(draft.closest('form')!)
  expect(draft).toHaveValue('Keep this draft')
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askOllama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()

  await user.click(trigger)
  expect(menu.getByRole('button', { name: 'Codex', pressed: true })).toBeVisible()
  await user.click(menu.getByRole('button', { name: 'Chat' }))
  await user.click(await menu.findByRole('button', { name: 'Direct model' }))
  expect(screen.getByLabelText('Chat connection')).toHaveTextContent('ChatGPT · Chat')
  expect(screen.getByRole('button', { name: 'Intelligence level, High' })).toBeVisible()
  expect(saveChat).toHaveBeenCalledWith(accountKey, 'shared')
  expect(saveCodex).toHaveBeenCalledTimes(1)
  expect(draft).toHaveValue('Keep this draft')
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  expect(bridge.askChatGPT).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    model: 'shared', prompt: 'Keep this draft', effort: 'high',
  }))
})

test('the saved Codex model is marked independently from the Chat model with the same slug', async () => {
  const { user, menu, draft, saveChat, saveCodex } = await openChatGPT()
  vi.stubGlobal('codexModelPreference', { read: async () => ({ accountKey, model: 'shared' }), save: saveCodex })
  await user.click(menu.getByRole('button', { name: 'Codex' }))
  const model = await menu.findByRole('button', { name: 'Coding model', pressed: false })
  expect(within(model).getByText('Saved')).toBeVisible()
  expect(screen.getByLabelText('Chat connection')).toHaveTextContent('OpenAI API')
  expect(draft).toHaveValue('Keep this draft')
  expect(saveChat).not.toHaveBeenCalled()
  expect(saveCodex).not.toHaveBeenCalled()
})

test('returning to the API hides the mode row and ignores a late Codex catalog', async () => {
  const { user, menu, list, draft, saveCodex } = await openChatGPT()
  let finish!: () => void
  list.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(catalog) }))
  await user.click(menu.getByRole('button', { name: 'Codex' }))
  await waitFor(() => expect(list).toHaveBeenCalledOnce())
  await user.click(menu.getByRole('button', { name: 'OpenAI API' }))
  await act(async () => finish())
  expect(menu.queryByRole('button', { name: 'Codex' })).toBeNull()
  expect(menu.queryByRole('button', { name: 'Coding model' })).toBeNull()
  expect(menu.getByRole('button', { name: 'GPT-6.2 Sol', pressed: true })).toBeEnabled()
  expect(saveCodex).not.toHaveBeenCalled()
  expect(draft).toHaveValue('Keep this draft')
})

test('empty and failed Codex catalogs allow retry without choosing a fallback model', async () => {
  const { user, menu, list, saveCodex, saveChat } = await openChatGPT()
  list.mockResolvedValueOnce({ status: 'success', models: [] }).mockResolvedValueOnce({ status: 'failed' })
  await user.click(menu.getByRole('button', { name: 'Codex' }))
  expect(await menu.findByText(/No .*models|catalog is empty/i)).toBeVisible()
  await user.click(menu.getByRole('button', { name: 'Refresh' }))
  expect(await menu.findByRole('alert')).toBeVisible()
  await user.click(menu.getByRole('button', { name: 'Retry' }))
  expect(await menu.findByRole('button', { name: 'Coding model' })).toBeEnabled()
  expect(saveChat).not.toHaveBeenCalled()
  expect(saveCodex).not.toHaveBeenCalled()
})

test('saved ChatGPT conversations in Recents keep their mode locked', async () => {
  const { chats, user, remount, list } = setupModes()
  chats.set('existing', {
    id: 'existing', title: 'Earlier chat', provider: 'openai', connection: 'chatgpt', mode: 'chat', accountKey,
    exchanges: [{ id: 'turn', question: 'Hello', reply: 'Hi', model: 'shared' }],
  })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Earlier chat' }))
  await user.click(await screen.findByRole('button', { name: /current model Direct model/ }))
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(await menu.findByRole('button', { name: 'Direct model' })).toBeEnabled()
  expect(menu.queryByRole('button', { name: 'Codex' })).toBeNull()
  expect(list).not.toHaveBeenCalled()
})
