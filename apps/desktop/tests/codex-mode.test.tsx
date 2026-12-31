import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const accountKey = 'account-a'
const chatModel = { slug: 'shared', displayName: 'Direct model', reasoningEfforts: ['medium', 'high'] }
const codexModel = { id: 'catalog-entry', model: 'shared', displayName: 'Coding model' }
const catalog = { status: 'success' as const, models: [codexModel] }

type Startup = {
  saved?: string
  cached?: boolean
  initial?: ReturnType<Window['listCodexModels']>
}

function setupModes({ saved, cached, initial }: Startup = {}) {
  const saveChat = vi.fn().mockResolvedValue({ ok: true })
  const saveCodex = vi.fn().mockResolvedValue({ ok: true })
  const list = vi.fn<Window['listCodexModels']>().mockResolvedValue(catalog)
  if (initial) list.mockImplementationOnce(() => initial)
  const read = vi.fn().mockResolvedValue({ accountKey, model: saved ?? null, models: cached ? catalog.models : undefined })
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: '1234' }) })
  vi.stubGlobal('chatGPTSignIn', { account: async () => ({ name: null, email: null, planAccess: true }) })
  vi.stubGlobal('listChatGPTModels', async () => ({ models: [chatModel] }))
  vi.stubGlobal('listCodexModels', list)
  vi.stubGlobal('chatGPTModelPreference', {
    read: async () => ({ accountKey, model: 'shared', efforts: { shared: 'high' } }), save: saveChat,
  })
  vi.stubGlobal('codexModelPreference', { read, save: saveCodex })
  return { ...setupDesktop(), list, read, saveChat, saveCodex }
}

async function openChatGPT() {
  const desktop = setupModes()
  const draft = screen.getByRole('textbox', { name: 'Message Redstein' })
  await desktop.user.type(draft, 'Keep this draft')
  const trigger = await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ })
  await desktop.user.click(trigger)
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(menu.queryByRole('button', { name: 'Codex' })).toBeNull()
  await desktop.user.click(within(menu.getByRole('group', { name: 'ChatGPT connection' })).getByRole('button', { name: 'ChatGPT' }))
  expect(await menu.findByRole('button', { name: 'Direct model' })).toBeEnabled()
  expect(desktop.list).toHaveBeenCalledOnce()
  return { ...desktop, trigger, draft, menu }
}

async function openCoding(startup?: Startup) {
  const desktop = setupModes(startup)
  desktop.codingProjects.set('project', 'Example')
  await desktop.user.click(screen.getByRole('button', { name: 'Coding' }))
  await desktop.user.click(await screen.findByRole('button', { name: 'Example' }))
  const draft = screen.getByRole('textbox', { name: 'Coding message' })
  await desktop.user.type(draft, 'Keep this draft')
  const trigger = screen.getByRole('button', { name: /^Select model/ })
  expect(desktop.list).toHaveBeenCalledOnce()
  return { ...desktop, trigger, draft }
}

async function selectCodex() {
  const desktop = await openCoding()
  await desktop.user.click(desktop.trigger)
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(menu.queryByRole('button', { name: 'OpenAI API' })).toBeNull()
  await desktop.user.click(await menu.findByRole('button', { name: 'Coding model' }))
  return desktop
}

test('Coding offers Codex, Local and Uncensored with matching provider icons and separate catalogs', async () => {
  const { user, trigger, draft, list, saveCodex } = await openCoding()
  const installed = vi.fn().mockResolvedValue({ models: [
    { id: 'home', name: 'Home', category: 'uncensored', status: 'available' },
  ] })
  vi.stubGlobal('localModelLibrary', { runtimeStatus: async () => ({ phase: 'ready', id: 'home' }), list: installed })
  await user.click(trigger)
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  const tabs = within(menu.getByRole('group', { name: 'AI providers' }))
  expect(tabs.getAllByRole('button')).toHaveLength(3)
  const standard = tabs.getByRole('button', { name: 'Local' })
  const codex = tabs.getByRole('button', { name: 'Codex', pressed: true })
  const local = tabs.getByRole('button', { name: 'Uncensored' })
  expect(codex.querySelector('svg g')).toBeTruthy()
  expect(local.querySelector('svg path[fill-rule="evenodd"]')).toBeTruthy()
  expect(installed).not.toHaveBeenCalled()
  await user.click(standard)
  expect(await menu.findByText(/Load a standard model/)).toBeVisible()
  expect(menu.queryByRole('button', { name: 'Home Uncensored' })).toBeNull()
  await user.type(menu.getByRole('searchbox'), 'xyz')
  await user.click(local)
  expect(menu.queryByRole('group', { name: 'Codex connection' })).toBeNull()
  expect(menu.getByRole('searchbox')).toHaveValue('')
  expect(menu.queryByText('Coding model')).toBeNull()
  expect(menu.queryByText('Standard')).toBeNull()
  await user.click(menu.getByRole('button', { name: 'Home Uncensored' }))
  await screen.findByRole('button', { name: 'Select model, current model Home Uncensored' })
  expect(trigger.querySelector('svg path[fill-rule="evenodd"]')).toBeTruthy()
  expect(saveCodex).not.toHaveBeenCalled()
  expect(draft).toHaveValue('Keep this draft')
  list.mockClear()
  await user.click(trigger)
  expect(local).toHaveAttribute('aria-pressed', 'true')
  expect(await menu.findByRole('button', { name: 'Home Uncensored', pressed: true })).toBeEnabled()
  expect(list).not.toHaveBeenCalled()
  await user.click(codex)
  await user.click(await menu.findByRole('button', { name: 'Coding model' }))
  expect(trigger.querySelector('svg g')).toBeTruthy()
  expect(saveCodex).toHaveBeenCalledWith(accountKey, 'shared')
})

test('Coding preloads both catalogs and keeps them across tab, workspace and chat changes', async () => {
  const { user, list, bridge, read, codingProjects } = setupModes()
  codingProjects.set('project', 'Example')
  await waitFor(() => expect(list).toHaveBeenCalledOnce())
  await waitFor(() => expect(bridge.listOpenAIModels).toHaveBeenCalledExactlyOnceWith(false))
  for (let visit = 0; visit < 2; visit++) {
    await user.click(screen.getByRole('button', { name: 'Coding' }))
    if (visit) {
      await user.click(screen.getByRole('button', { name: 'New chat for Example' }))
      expect(screen.getByRole('button', { name: 'Choose project' })).toHaveTextContent('Example')
    }
    const trigger = screen.getByRole('button', { name: 'Select model' })
    await user.click(trigger)
    const menu = within(screen.getByRole('group', { name: 'Select model' }))
    const connections = within(menu.getByRole('group', { name: 'Codex connection' }))
    for (const name of ['API', 'Codex', 'API']) {
      await user.click(connections.getByRole('button', { name }))
      expect(menu.queryByText(/Loading/)).toBeNull()
      expect(menu.getByRole('button', { name: name === 'API' ? 'GPT-6.2 Sol' : 'Coding model' })).toBeEnabled()
    }
    await user.click(trigger)
    expect(bridge.listOpenAIModels).toHaveBeenCalledExactlyOnceWith(false)
    expect(list).toHaveBeenCalledOnce()
    expect(read).toHaveBeenCalledOnce()
    await user.click(screen.getByRole('button', { name: 'Ask Redstein' }))
  }
  expect(bridge.listOpenAIModels).toHaveBeenCalledExactlyOnceWith(false)
})

test('API refresh in either workspace updates options and preserves independent model choices', async () => {
  const send = vi.fn<Window['sendCodexMessage']>()
  vi.stubGlobal('sendCodexMessage', send)
  const { user, trigger, bridge, list } = await openCoding()
  const button = (name: string | RegExp) => screen.getByRole('button', { name })
  await user.click(trigger)
  await user.click(button('API'))
  bridge.listOpenAIModels.mockResolvedValueOnce({
    models: ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-mini'],
    reasoning_efforts: { 'gpt-6.2-sol': ['low', 'high'], 'gpt-6.2-astra': ['medium', 'high'] },
    speed_tiers: { 'gpt-6.2-sol': ['fast'], 'gpt-6.2-astra': ['fast'] },
  })
  await user.click(button('Refresh'))
  await user.click(button('GPT-6.2 Astra'))
  await user.click(button('Speed, Normal'))
  await user.click(button('Fast'))
  await user.click(button('Intelligence level, Medium'))
  await user.click(button('High'))

  await user.click(button('Ask Redstein'))
  expect(button('Intelligence level, Low')).toBeEnabled()
  expect(button('Speed, Normal')).toBeEnabled()
  await user.click(button(/current model GPT-6.2 Sol/))
  expect(button('GPT-6 Mini')).toBeEnabled()
  bridge.listOpenAIModels.mockResolvedValueOnce({
    models: ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-nano'],
    reasoning_efforts: { 'gpt-6.2-astra': ['medium', 'low'] },
  })
  await user.click(button('Refresh'))
  await user.click(button('Coding'))
  expect(button('Intelligence level, Medium')).toBeEnabled()
  expect(screen.queryByRole('button', { name: /^Speed,/ })).toBeNull()
  await user.click(button(/current model GPT-6.2 Astra/))
  expect(button('GPT-6 Nano')).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'GPT-6 Mini' })).toBeNull()
  expect(bridge.listOpenAIModels.mock.calls).toEqual([[false], [true], [true]])
  expect(list).toHaveBeenCalledOnce()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(send).not.toHaveBeenCalled()
})

test('removing a Coding API model from Ask preserves the draft and requires a new model', async () => {
  const { user, trigger, bridge } = await openCoding()
  const button = (name: string | RegExp) => screen.getByRole('button', { name })
  await user.click(trigger)
  await user.click(button('API'))
  await user.click(button('GPT-6.2 Astra'))
  expect(button('Send message')).toBeEnabled()
  await user.click(button('Ask Redstein'))
  await user.click(button(/current model GPT-6.2 Sol/))
  bridge.listOpenAIModels.mockResolvedValueOnce({ models: ['gpt-6.2-sol'], reasoning_efforts: {} })
  await user.click(button('Refresh'))
  await user.click(button('Coding'))
  expect(button('Send message')).toBeDisabled()
  expect(button('Explore')).toBeDisabled()
  expect(screen.getByRole('textbox', { name: 'Coding message' })).toHaveValue('Keep this draft')
  await user.click(button('Select model'))
  expect(button('API')).toHaveAttribute('aria-pressed', 'true')
  expect(screen.queryByRole('button', { name: 'GPT-6.2 Astra' })).toBeNull()
  await user.click(button('GPT-6.2 Sol'))
  expect(button('Send message')).toBeEnabled()
  expect(bridge.listOpenAIModels.mock.calls).toEqual([[false], [true]])
})

test('Coding uses Codex order and API labels while preserving connection-specific models and IDs', async () => {
  const models = [
    { id: 'first', model: 'gpt-6.2-astra', displayName: 'GPT-6.2-Astra' },
    { id: 'exclusive', model: 'gpt-6.1-terra', displayName: 'GPT-6.1-Terra' },
    { id: 'last', model: 'gpt-6.2-sol', displayName: 'GPT-6.2-Sol' },
  ]
  const { user, trigger, bridge, saveCodex } = await openCoding({
    initial: Promise.resolve({ status: 'success', models }),
  })
  const send = vi.fn<Window['sendCodexMessage']>().mockResolvedValue({ status: 'success', text: 'Done' })
  vi.stubGlobal('sendCodexMessage', send)
  await user.click(trigger)
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  const labels = () => menu.getAllByRole('button', { name: /^GPT-/ }).map(row => row.textContent)
  expect(labels()).toEqual(['GPT-6.2 Astra', 'GPT-6.1 Terra', 'GPT-6.2 Sol'])
  await user.click(menu.getByRole('button', { name: 'API' }))
  bridge.listOpenAIModels.mockResolvedValueOnce({
    models: ['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6-mini', 'gpt-6.2-astra'], reasoning_efforts: {},
  })
  await user.click(menu.getByRole('button', { name: 'Refresh' }))
  await menu.findByRole('button', { name: 'GPT-6 Mini' })
  expect(labels()).toEqual(['GPT-6.2 Astra', 'GPT-6.2 Sol', 'GPT-6 Luna', 'GPT-6 Mini'])
  await user.click(menu.getByRole('button', { name: 'GPT-6.2 Astra' }))
  expect(trigger).toHaveAccessibleName('Select model, current model GPT-6.2 Astra')
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  expect(send).toHaveBeenCalledExactlyOnceWith(expect.any(String), expect.objectContaining({
    connection: 'openai-api', model: 'gpt-6.2-astra',
  }))
  expect(saveCodex).not.toHaveBeenCalled()
  await screen.findByText('Done')
})

test('Coding reuses API models without changing Ask and Codex preferences', async () => {
  const { user, trigger, draft, list, saveCodex, saveChat, bridge } = await openCoding()
  localStorage.setItem('openai.chatModel', 'ask-model')
  bridge.listOpenAIModels.mockClear()
  await user.click(trigger)
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  const connections = within(menu.getByRole('group', { name: 'Codex connection' }))
  expect(connections.getAllByRole('button')).toHaveLength(2)
  expect(connections.getByRole('button', { name: 'Codex', pressed: true })).toBeEnabled()
  expect(await menu.findByRole('button', { name: 'Coding model' })).toBeEnabled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  await user.click(connections.getByRole('button', { name: 'API' }))
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(menu.queryByText('Coding model')).toBeNull()
  await user.click(await menu.findByRole('button', { name: 'GPT-6.2 Sol' }))
  expect(trigger).toHaveAccessibleName('Select model, current model GPT-6.2 Sol')
  expect(draft).toHaveValue('Keep this draft')
  expect(localStorage.getItem('openai.chatModel')).toBe('ask-model')
  expect(saveCodex).not.toHaveBeenCalled()
  expect(saveChat).not.toHaveBeenCalled()
  list.mockClear()
  await user.click(trigger)
  expect(await menu.findByRole('button', { name: 'GPT-6.2 Sol', pressed: true })).toBeEnabled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  await user.click(menu.getByRole('button', { name: 'Refresh' }))
  expect(bridge.listOpenAIModels).toHaveBeenCalledExactlyOnceWith(true)
  expect(list).not.toHaveBeenCalled()
})

test('new Ask Redstein chats offer direct ChatGPT without a Codex mode switch', async () => {
  const { user, draft, menu, bridge, saveChat, saveCodex, list } = await openChatGPT()
  expect(menu.queryByRole('group', { name: 'Mode' })).toBeNull()
  expect(menu.queryByRole('button', { name: 'Codex' })).toBeNull()
  await user.click(menu.getByRole('button', { name: 'Direct model' }))
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(screen.getByRole('button', { name: 'Intelligence level, High' })).toBeVisible()
  expect(saveChat).toHaveBeenCalledWith(accountKey, 'shared')
  expect(saveCodex).not.toHaveBeenCalled()
  expect(list).toHaveBeenCalledOnce()
  expect(draft).toHaveValue('Keep this draft')
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  expect(bridge.askChatGPT).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    model: 'shared', prompt: 'Keep this draft', effort: 'high',
  }))
})

test('a blocked Codex request restores the Coding draft without fallback', async () => {
  const { user, trigger, draft, bridge, saveChat, saveCodex, emitUpdate } = await selectCodex()
  let block!: () => void
  const send = vi.fn().mockImplementation(() => new Promise(resolve => {
    block = () => resolve({ status: 'blocked' })
  }))
  vi.stubGlobal('sendCodexMessage', send)
  expect(saveCodex).toHaveBeenCalledWith(accountKey, 'shared')
  expect(saveChat).not.toHaveBeenCalled()
  expect(trigger).toHaveAccessibleName('Select model, current model Coding model')
  expect(screen.queryByRole('button', { name: /Intelligence level/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
  await user.type(draft, '{Enter}')
  const requestId = send.mock.calls[0][0]
  act(() => emitUpdate(requestId, 'Partial text'))
  expect(await screen.findByText('Partial text')).toBeVisible()
  await act(async () => block())
  act(() => emitUpdate(requestId, 'Late text'))
  expect(screen.queryByText(/Partial text|Late text/)).toBeNull()
  expect(await screen.findByText(/File access and commands are disabled/)).toBeVisible()
  expect(send).toHaveBeenCalledOnce()
  expect(draft).toHaveValue('Keep this draft')
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('Codex saves its background reply once and resumes from the latest saved turn', async () => {
  const { user, draft, bridge, emitUpdate } = await selectCodex()
  let finish!: () => void
  const send = vi.fn().mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ status: 'success', text: 'Coding answer' })
  })).mockResolvedValue({ status: 'success', text: 'Another answer' })
  vi.stubGlobal('sendCodexMessage', send)
  expect(screen.getByRole('button', { name: 'Attach files' })).toBeEnabled()
  expect(screen.queryByLabelText('Choose attachments')).toBeNull()
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  fireEvent.submit(draft.closest('form')!)
  expect(send).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledWith(expect.any(String), { workspace: 'coding', projectId: 'project', chatId: expect.any(String), accountKey, model: 'shared', prompt: 'Keep this draft' })
  const [requestId, input] = send.mock.calls[0]
  act(() => {
    emitUpdate('unrelated', 'Ignored')
    emitUpdate(requestId, 'Cod')
    emitUpdate(requestId, 'ing')
  })
  const transcript = within(screen.getByRole('log', { name: 'Conversation' }))
  expect(await transcript.findByText('Coding')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Attach files' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Stop response' })).toBeEnabled()
  await user.click(screen.getByRole('button', { name: 'Ask Redstein' }))
  const other = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(other, 'Other draft')
  act(() => emitUpdate(requestId, ' answer'))
  await act(async () => finish())
  act(() => emitUpdate(requestId, 'Late text'))
  expect(other).toHaveValue('Other draft')
  expect(screen.queryByText('Coding answer')).toBeNull()
  expect(bridge.desktopChats.save).toHaveBeenCalledExactlyOnceWith(
    input.chatId, requestId, input.prompt, 'Coding answer', input.model, undefined, 'project',
    { workspace: 'coding', connection: 'chatgpt', mode: 'codex', accountKey },
  )
  await user.click(screen.getByRole('button', { name: 'Coding' }))
  expect(await screen.findByText('Coding answer')).toBeVisible()
  expect(screen.getByRole('button', { name: /current model/ })).toBeEnabled()
  await user.type(screen.getByRole('textbox', { name: 'Coding message' }), 'Another question{Enter}')
  expect(await screen.findByText('Another answer')).toBeVisible()
  expect(screen.getAllByText('Coding answer')).toHaveLength(1)
  expect(send.mock.calls[1][0]).not.toBe(requestId)
  expect(send).toHaveBeenLastCalledWith(expect.any(String), {
    workspace: 'coding', projectId: 'project', chatId: input.chatId, accountKey, model: 'shared', prompt: 'Another question', previousTurnId: requestId,
  })
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).toHaveBeenCalledTimes(2)
  expect(bridge.desktopChats.generateTitle).not.toHaveBeenCalled()
})

async function startCodex() {
  const desktop = await selectCodex()
  const { user, draft } = desktop
  const finish: ((text: string) => void)[] = []
  const send = vi.fn<Window['sendCodexMessage']>(() => new Promise(resolve => {
    finish.push(text => resolve({ status: 'success', text }))
  }))
  vi.stubGlobal('sendCodexMessage', send)
  await user.type(draft, '{Enter}')
  return { ...desktop, finish, send, id: send.mock.calls[0][0] }
}

test('stopping Coding while both workspaces stream leaves Ask Redstein running', async () => {
  const desktop = await startCodex()
  const { user, id, emitUpdate, bridge, requests, chats, codingChats } = desktop
  act(() => emitUpdate(id, 'Coding partial'))
  await screen.findByText('Coding partial')
  await user.click(screen.getByRole('button', { name: 'Ask Redstein' }))
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Ask question{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  act(() => desktop.emit(0, 'Ask part'))
  await screen.findByText('Ask part')

  await user.click(screen.getByRole('button', { name: 'Coding' }))
  await user.click(screen.getByRole('button', { name: 'Stop response' }))
  expect(bridge.stopRedstein).toHaveBeenCalledExactlyOnceWith(id)
  await user.click(screen.getByRole('button', { name: 'Ask Redstein' }))
  act(() => {
    emitUpdate(id, ' late text')
    desktop.emit(0, ' continued')
  })
  await act(async () => desktop.finish[0]('Coding partial late text'))
  expect(await screen.findByText('Ask part continued')).toBeVisible()
  expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'true')
  await act(async () => requests[0].resolve({ reply: 'Ask part continued.' }))
  await waitFor(() => expect(chats.get(requests[0].chatId)?.exchanges).toHaveLength(1))
  expect(chats.get(requests[0].chatId)?.exchanges[0].reply).toBe('Ask part continued.')
  await user.click(screen.getByRole('button', { name: 'Coding' }))
  expect(await screen.findByText('Coding partial')).toBeVisible()
  expect(screen.queryByText(/late text|Ask part/)).toBeNull()
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  expect(codingChats.size).toBe(0)
  const completed = bridge.desktopChats.save.mock.calls.filter(call => call[3] === 'Ask part continued.')
  expect(completed).toHaveLength(1)
})

test('background Coding interruption restores only its draft and reopening never resends', async () => {
  const { user, send, finish, emitUpdate, bridge, codingChats, remount } = await startCodex()
  const { chatId } = send.mock.calls[0][1]
  await act(async () => finish[0]('Saved answer'))
  await waitFor(() => expect(codingChats.get(chatId)?.exchanges).toHaveLength(1))
  let interrupt!: () => void
  send.mockImplementationOnce(() => new Promise(resolve => {
    interrupt = () => resolve({ status: 'interrupted' })
  }))
  await screen.findByText('Saved answer')
  await user.type(screen.getByRole('textbox', { name: 'Coding message' }), 'Continue{Enter}')
  await waitFor(() => expect(send).toHaveBeenCalledTimes(2))
  const [requestId] = send.mock.calls[1]
  act(() => emitUpdate(requestId, 'Partial answer'))
  await screen.findByText('Partial answer')
  await user.click(screen.getByRole('button', { name: 'Ask Redstein' }))
  const ask = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(ask, 'Ask draft')
  await act(async () => interrupt())
  act(() => emitUpdate(requestId, 'Stale answer'))
  expect(ask).toHaveValue('Ask draft')
  expect(screen.queryByText(/Codex stopped unexpectedly|Partial answer|Stale answer/)).toBeNull()

  await user.click(screen.getByRole('button', { name: 'Coding' }))
  expect(await screen.findByText(/Codex stopped unexpectedly/)).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Coding message' })).toHaveValue('Continue')
  expect(screen.queryByText(/Partial answer|Stale answer/)).toBeNull()
  expect(send).toHaveBeenCalledTimes(2)

  remount()
  await user.click(screen.getByRole('button', { name: 'Coding' }))
  await user.click(await screen.findByRole('button', { name: 'Keep this draft' }))
  expect(await screen.findByText('Saved answer')).toBeVisible()
  expect(screen.queryByText(/Partial answer|Stale answer|^Continue$/)).toBeNull()
  expect(screen.getByRole('textbox', { name: 'Coding message' })).toHaveValue('')
  expect(codingChats.get(chatId)?.projectId).toBe('project')
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledTimes(2)
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

test('stopping Codex before any text restores the draft and waits for cleanup before retry', async () => {
  const { user, draft, bridge, send, id, finish, emitUpdate } = await startCodex()
  let stopped!: () => void
  bridge.stopRedstein.mockImplementationOnce(() => new Promise<void>(resolve => { stopped = resolve }))
  await user.click(screen.getByRole('button', { name: 'Stop response' }))
  expect(bridge.stopRedstein).toHaveBeenCalledExactlyOnceWith(id)
  expect(draft).toHaveValue('Keep this draft')
  const retry = screen.getByRole('button', { name: 'Send message' })
  expect(retry).toBeDisabled()
  await act(async () => stopped())
  await user.click(retry)
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[1][0]).not.toBe(id)
  act(() => emitUpdate(id, 'Late text'))
  await act(async () => finish[0]('Late answer'))
  await act(async () => finish[1]('Fresh answer'))
  expect(await screen.findByText('Fresh answer')).toBeVisible()
  expect(screen.queryByText(/Late text|Late answer|Stopped/)).toBeNull()
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save.mock.calls[0][1]).toBe(send.mock.calls[1][0])
})

test('returning during the first reply restores the cached choice after Stop enables the picker', async () => {
  const { user, send, list, saveCodex } = await startCodex()
  await user.click(screen.getByRole('button', { name: 'Ask Redstein' }))
  const read = vi.fn().mockResolvedValue({ accountKey, model: 'shared', models: catalog.models })
  vi.stubGlobal('codexModelPreference', { read, save: saveCodex })
  await user.click(screen.getByRole('button', { name: 'Coding' }))
  expect(read).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Stop response' }))
  expect(await screen.findByRole('button', { name: /current model Coding model/ })).toBeEnabled()
  expect(screen.getByRole('textbox', { name: 'Coding message' })).toHaveValue('Keep this draft')
  expect(list).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledOnce()
})

test('stopping Codex keeps only the visible partial reply in memory', async () => {
  const { user, draft, bridge, id, finish, emitUpdate } = await startCodex()
  act(() => emitUpdate(id, 'Visible'))
  expect(await screen.findByText('Visible')).toBeVisible()
  const stop = screen.getByRole('button', { name: 'Stop response' })
  act(() => {
    emitUpdate(id, ' buffered')
    fireEvent.click(stop)
  })
  expect(await screen.findByText('Stopped')).toBeVisible()
  expect(bridge.stopRedstein).toHaveBeenCalledExactlyOnceWith(id)
  await user.type(draft, 'Next turn{Enter}')
  act(() => emitUpdate(id, ' late'))
  await act(async () => finish[0]('Visible buffered late'))
  await act(async () => finish[1]('Next answer'))
  expect(await screen.findByText('Next answer')).toBeVisible()
  expect(screen.getAllByText('Visible')).toHaveLength(1)
  expect(screen.queryByText(/buffered| late/)).toBeNull()
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save.mock.calls[0][3]).toBe('Next answer')
  expect(bridge.desktopChats.save.mock.calls[0][7]?.previousTurnId).toBeUndefined()
})

test('retrying a Codex save keeps the same completed turn without resending', async () => {
  const { user, bridge, send, finish } = await startCodex()
  const save = bridge.desktopChats.save
  save.mockResolvedValueOnce({ error: 'Storage unavailable' })
  await act(async () => finish[0]('Saved on retry'))
  await user.click(await screen.findByRole('button', { name: 'Retry saving reply' }))
  await waitFor(() => expect(save).toHaveBeenCalledTimes(2))
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0])
  expect(send).toHaveBeenCalledOnce()
})

test('Ask and Coding keep simultaneous Codex measurements separate until restart', async () => {
  const { chats, codingProjects, user, remount, emitUpdate, list } = setupModes({ saved: 'shared' })
  list.mockResolvedValue({ status: 'success', models: [{ ...codexModel, speeds: ['fast'] }] })
  chats.set('legacy', {
    id: 'legacy', title: 'Ask history', mode: 'codex', connection: 'chatgpt', accountKey,
    exchanges: [{ id: 'saved', model: 'shared', question: 'First', reply: 'Saved answer', connection: 'chatgpt' }],
  })
  codingProjects.set('project', 'Example')
  const finish: ((text: string, outputTokens: number) => void)[] = []
  const send = vi.fn<Window['sendCodexMessage']>(() => new Promise(resolve => {
    finish.push((text, outputTokens) => resolve({ status: 'success', text, outputTokens }))
  }))
  vi.stubGlobal('sendCodexMessage', send)
  remount()
  await user.click(await screen.findByRole('button', { name: 'Ask history' }))
  await screen.findByText('Saved answer')
  await user.click(await screen.findByRole('button', { name: 'Speed, Normal' }))
  await user.click(await screen.findByRole('button', { name: 'Fast' }))
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Continue{Enter}')
  expect(send.mock.calls[0][1]).toMatchObject({ chatId: 'legacy', speed: 'fast' })
  await user.click(screen.getByRole('button', { name: 'Coding' }))
  await user.click(await screen.findByRole('button', { name: 'Example' }))
  await screen.findByRole('button', { name: /current model Coding model/ })
  await user.type(screen.getByRole('textbox', { name: 'Coding message' }), 'Code{Enter}')
  act(() => {
    emitUpdate(send.mock.calls[1][0], 'Coding')
    emitUpdate(send.mock.calls[0][0], 'Ask')
  })
  await act(async () => finish[0]('Ask complete', 31))
  expect(screen.queryByRole('group', { name: 'Reply statistics' })).toBeNull()
  await act(async () => finish[1]('Coding complete', 72))
  expect(await screen.findByLabelText('Reply statistics')).toHaveTextContent('72 tokens')
  await user.click(screen.getByRole('button', { name: 'Ask Redstein' }))
  expect(await screen.findByLabelText('Reply statistics')).toHaveTextContent('31 tokens')
  expect(chats.get('legacy')?.exchanges.at(-1)).not.toHaveProperty('statistics')
  remount()
  await user.click(await screen.findByRole('button', { name: 'Ask history' }))
  expect(await screen.findByText('Ask complete')).toBeVisible()
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  expect(send).toHaveBeenCalledTimes(2)
})

test('reopening two Codex chats keeps each model and prior turn separate, even after restart', async () => {
  const { chats, user, remount, bridge, list } = setupModes()
  for (const id of ['alpha', 'beta', 'other']) {
    chats.set(id, {
      id, title: 'Saved ' + id, mode: 'codex', connection: 'chatgpt', accountKey: id === 'other' ? 'account-b' : accountKey,
      exchanges: [{ id: id + '-turn', model: id, question: 'First question', reply: 'First ' + id, connection: 'chatgpt' }],
    })
  }
  const send = vi.fn().mockResolvedValue({ status: 'success', text: 'New reply' })
  vi.stubGlobal('sendCodexMessage', send)
  list.mockClear()
  remount()
  for (const id of ['alpha', 'beta']) {
    await user.click(await screen.findByRole('button', { name: 'Saved ' + id }))
    expect(await screen.findByText('First ' + id)).toBeVisible()
    expect(screen.queryByLabelText('Chat connection')).toBeNull()
    expect(screen.getByRole('button', { name: 'Select model, current model ' + id })).toBeDisabled()
    await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Continue{Enter}')
    expect(await screen.findByText('New reply')).toBeVisible()
    expect(send).toHaveBeenLastCalledWith(expect.any(String), {
      chatId: id, accountKey, model: id, previousTurnId: id + '-turn', prompt: 'Continue',
    })
    expect(bridge.desktopChats.save.mock.lastCall?.[7]).toEqual({
      connection: 'chatgpt', mode: 'codex', accountKey, previousTurnId: id + '-turn',
    })
  }
  await user.click(await screen.findByRole('button', { name: 'Saved other' }))
  expect(await screen.findByText(/This chat uses another ChatGPT account/)).toBeVisible()
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Keep{Enter}')
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Keep')
  expect(send).toHaveBeenCalledTimes(2)
  expect(list).toHaveBeenCalledOnce()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

async function streamSavedTurn(status: 'interrupted' | 'unauthorized') {
  const { chats, user, remount, bridge, emitUpdate } = setupModes()
  chats.set('existing', {
    id: 'existing', title: 'Saved chat', mode: 'codex', connection: 'chatgpt', accountKey,
    exchanges: [{ id: 'saved', model: 'shared', question: 'First', reply: 'Saved answer', connection: 'chatgpt' }],
  })
  let interrupt!: () => void
  const send = vi.fn().mockImplementationOnce(() => new Promise(resolve => {
    interrupt = () => resolve({ status })
  })).mockResolvedValue({ status: 'success', text: 'Fresh answer' })
  vi.stubGlobal('sendCodexMessage', send)
  remount()
  await user.click(await screen.findByRole('button', { name: 'Saved chat' }))
  expect(await screen.findByText('Saved answer')).toBeVisible()
  const draft = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(draft, 'Continue{Enter}')
  const [requestId] = send.mock.calls[0]
  act(() => emitUpdate(requestId, 'Partial answer'))
  expect(await screen.findByText('Partial answer')).toBeVisible()
  return { user, bridge, send, interrupt, draft, emitUpdate, requestId }
}

test('disconnecting in Settings preserves a Codex draft through sign-in with the same account', async () => {
  const { user, bridge, send, interrupt } = await streamSavedTurn('unauthorized')
  const account = await window.chatGPTSignIn.account()
  let connected = true
  vi.stubGlobal('codexModelPreference', {
    read: async () => connected ? { accountKey, model: 'shared' } : { error: 'Signed out' },
  })
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: null }) })
  vi.stubGlobal('chatGPTSignIn', {
    account: async () => connected ? account : null,
    disconnect: async () => {
      connected = false
      interrupt()
      return { status: 'disconnected' }
    },
    start: async () => {
      connected = true
      return { status: 'signed-in', account }
    },
  })
  async function openSettings() {
    await user.click(screen.getByRole('button', { name: 'JR profile and settings' }))
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    return within(screen.getByRole('region', { name: 'ChatGPT' }))
  }
  const settings = await openSettings()
  await user.click(await settings.findByRole('button', { name: 'Disconnect ChatGPT' }))
  expect(await settings.findByRole('button', { name: 'Sign in' })).toBeEnabled()
  await user.click(screen.getByRole('button', { name: 'Ask Redstein' }))
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Continue')
  expect(screen.queryByText('Partial answer')).toBeNull()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()

  const reconnect = await openSettings()
  await user.click(await reconnect.findByRole('button', { name: 'Sign in' }))
  expect(await reconnect.findByRole('button', { name: 'Disconnect ChatGPT' })).toBeEnabled()
  await user.click(screen.getByRole('button', { name: 'Ask Redstein' }))
  const retry = screen.getByRole('button', { name: 'Send message' })
  await waitFor(() => expect(retry).toBeEnabled())
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Continue')
  expect(screen.getByText('Saved answer')).toBeVisible()
  expect(send).toHaveBeenCalledOnce()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await user.click(retry)
  expect(await screen.findByText('Fresh answer')).toBeVisible()
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[1][1]).toEqual(send.mock.calls[0][1])
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

test.each([
  ['interrupted', /Codex stopped unexpectedly/],
  ['unauthorized', /Check your ChatGPT sign-in and plan access/],
] as const)('Codex %s restores the draft in a saved chat and waits for a manual send', async (status, notice) => {
  const { user, bridge, send, interrupt, draft, emitUpdate, requestId } = await streamSavedTurn(status)
  await act(async () => interrupt())
  expect(await screen.findByText(notice)).toBeVisible()
  expect(draft).toHaveValue('Continue')
  expect(screen.getByText('Saved answer')).toBeVisible()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(send).toHaveBeenCalledOnce()
  await user.type(draft, ' please{Enter}')
  act(() => emitUpdate(requestId, 'Stale answer'))
  expect(await screen.findByText('Fresh answer')).toBeVisible()
  expect(screen.queryByText(/Partial answer|Stale answer/)).toBeNull()
  expect(send).toHaveBeenCalledTimes(2)
  expect(send.mock.calls[1][0]).not.toBe(requestId)
  expect(send.mock.calls[1][1]).toEqual({
    chatId: 'existing', accountKey, model: 'shared', previousTurnId: 'saved', prompt: 'Continue please',
  })
  expect(bridge.desktopChats.save).toHaveBeenCalledOnce()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('Codex completion reveals the full reply immediately without cancelling', async () => {
  localStorage.setItem('redstein.motion', 'enabled')
  const { bridge, finish } = await startCodex()
  const answer = 'Full answer. '.repeat(80).trim()
  await act(async () => finish[0](answer))
  expect(screen.getByText(answer)).toBeVisible()
  expect(bridge.stopRedstein).not.toHaveBeenCalled()
  expect(screen.queryByText('Stopped')).toBeNull()
})

test('a shorter final answer replaces all previously displayed Codex text', async () => {
  const { user, draft, emitUpdate } = await selectCodex()
  let finish!: () => void
  const send = vi.fn().mockImplementation(() => new Promise(resolve => {
    finish = () => resolve({ status: 'success', text: 'Corrected' })
  }))
  vi.stubGlobal('sendCodexMessage', send)
  await user.type(draft, '{Enter}')
  act(() => emitUpdate(send.mock.calls[0][0], 'Preliminary answer'))
  expect(await screen.findByText('Preliminary answer')).toBeVisible()
  await act(async () => finish())
  expect(await screen.findByText('Corrected')).toBeVisible()
  expect(screen.queryByText('Preliminary answer')).toBeNull()
})

test('a warm Coding picker restores the saved model without a catalog request or a loading flash', async () => {
  const { user, list, read, saveCodex } = setupModes({ saved: 'shared', cached: true })
  await user.click(screen.getByRole('button', { name: 'Coding' }))
  const trigger = await screen.findByRole('button', { name: /current model Coding model/ })
  for (let opening = 0; opening < 2; opening++) {
    await user.click(trigger)
    const row = screen.getByRole('button', { name: 'Coding model' })
    expect(screen.queryByText(/Loading models/)).toBeNull()
    expect(row).toBeEnabled()
    expect(row).toHaveAttribute('aria-pressed', 'true')
    await user.click(trigger)
  }
  expect(read).toHaveBeenCalledOnce()
  expect(list).not.toHaveBeenCalled()
  expect(saveCodex).not.toHaveBeenCalled()
})

test('a cold picker loads once, reuses the session catalog and clears a removed model on refresh', async () => {
  const { user, trigger, list, saveCodex } = await openCoding()
  await user.click(trigger)
  await user.click(await screen.findByRole('button', { name: 'Coding model' }))
  expect(list).toHaveBeenCalledExactlyOnceWith(false)
  vi.stubGlobal('codexModelPreference', {
    read: async () => ({ accountKey, model: 'shared', models: catalog.models }), save: saveCodex,
  })
  await user.click(trigger)
  expect(list).toHaveBeenCalledOnce()
  list.mockResolvedValueOnce({ status: 'success', models: [{ id: 'other', model: 'other', displayName: 'New model' }] })
  await user.click(screen.getByRole('button', { name: 'Refresh' }))
  expect(list).toHaveBeenLastCalledWith(true)
  expect(await screen.findByRole('button', { name: 'New model', pressed: false })).toBeEnabled()
  expect(trigger).toHaveAccessibleName('Select model')
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  expect(saveCodex).toHaveBeenCalledOnce()
})

test('a failed manual refresh invalidates the choice even when the picker was closed', async () => {
  const { user, trigger, list, draft, saveCodex } = await selectCodex()
  vi.stubGlobal('codexModelPreference', {
    read: async () => ({ accountKey, model: 'shared', models: catalog.models }), save: saveCodex,
  })
  let finish!: () => void
  list.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ status: 'failed' }) }))
  await user.click(trigger)
  await user.click(screen.getByRole('button', { name: 'Refresh' }))
  await waitFor(() => expect(list).toHaveBeenLastCalledWith(true))
  await user.click(trigger)
  await act(async () => finish())
  expect(trigger).toHaveAccessibleName('Select model')
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  expect(draft).toHaveValue('Keep this draft')
})

test('the saved Codex model is restored independently from the Chat model with the same slug', async () => {
  const { user, trigger, draft, saveChat, saveCodex } = await openCoding({ saved: 'shared' })
  await user.click(trigger)
  expect(await screen.findByRole('button', { name: 'Coding model', pressed: true })).toBeVisible()
  expect(trigger).toHaveAccessibleName('Select model, current model Coding model')
  expect(draft).toHaveValue('Keep this draft')
  expect(saveChat).not.toHaveBeenCalled()
  expect(saveCodex).not.toHaveBeenCalled()
})

test('returning to Ask Redstein ignores a late Codex catalog', async () => {
  let finish!: () => void
  const { user, trigger, list, saveCodex } = await openCoding({
    initial: new Promise(resolve => { finish = () => resolve(catalog) }),
  })
  await user.click(trigger)
  await waitFor(() => expect(list).toHaveBeenCalledOnce())
  await user.click(screen.getByRole('button', { name: 'Ask Redstein' }))
  await act(async () => finish())
  await user.click(await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ }))
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(menu.queryByRole('button', { name: 'Coding model' })).toBeNull()
  expect(menu.getByRole('button', { name: 'GPT-6.2 Sol', pressed: true })).toBeEnabled()
  expect(saveCodex).not.toHaveBeenCalled()
})

test('failed Codex preference saves allow retry and keep the model unselected', async () => {
  const { user, trigger, saveCodex } = await openCoding()
  saveCodex.mockResolvedValueOnce({ error: 'Unavailable' })
  await user.click(trigger)
  const model = await screen.findByRole('button', { name: 'Coding model' })
  await user.click(model)
  expect(await screen.findByText(/Could not save your Codex model/)).toBeVisible()
  expect(trigger).toHaveAccessibleName('Select model')
  await user.click(model)
  expect(trigger).toHaveAccessibleName('Select model, current model Coding model')
})

test('empty and failed Codex catalogs allow retry without choosing a fallback model', async () => {
  const { user, trigger, list, saveCodex, saveChat } = await openCoding({
    initial: Promise.resolve({ status: 'success', models: [] }),
  })
  list.mockResolvedValueOnce({ status: 'failed' })
  await user.click(trigger)
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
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
  list.mockClear()
  remount()
  await user.click(await screen.findByRole('button', { name: 'Earlier chat' }))
  await user.click(await screen.findByRole('button', { name: /current model Direct model/ }))
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(await menu.findByRole('button', { name: 'Direct model' })).toBeEnabled()
  expect(menu.queryByRole('button', { name: 'Codex' })).toBeNull()
  expect(list).toHaveBeenCalledOnce()
})
