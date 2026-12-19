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

test('a blocked Codex request restores the draft without fallback and allows switching back to Chat', async () => {
  const { user, trigger, draft, menu, bridge, saveChat, saveCodex, emitUpdate } = await openChatGPT()
  let block!: () => void
  const send = vi.fn().mockImplementation(() => new Promise(resolve => {
    block = () => resolve({ status: 'blocked' })
  }))
  vi.stubGlobal('sendCodexMessage', send)
  await user.click(menu.getByRole('button', { name: 'Codex' }))
  await user.click(await menu.findByRole('button', { name: 'Coding model' }))
  expect(saveCodex).toHaveBeenCalledWith(accountKey, 'shared')
  expect(saveChat).not.toHaveBeenCalled()
  expect(screen.getByLabelText('Chat connection')).toHaveTextContent('ChatGPT · Codex')
  expect(screen.getByText(/Codex uses this chat’s saved messages/)).toBeVisible()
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

test('Codex saves its background reply once and resumes from the latest saved turn', async () => {
  const { user, draft, menu, bridge, emitUpdate } = await openChatGPT()
  let finish!: () => void
  const send = vi.fn().mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ status: 'success', text: 'Coding answer' })
  })).mockResolvedValue({ status: 'success', text: 'Another answer' })
  vi.stubGlobal('sendCodexMessage', send)
  await user.click(menu.getByRole('button', { name: 'Codex' }))
  await user.click(await menu.findByRole('button', { name: 'Coding model' }))
  expect(screen.getByRole('button', { name: 'Attach files' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  fireEvent.submit(draft.closest('form')!)
  expect(send).toHaveBeenCalledOnce()
  expect(send).toHaveBeenCalledWith(expect.any(String), { chatId: expect.any(String), accountKey, model: 'shared', prompt: 'Keep this draft' })
  const [requestId, input] = send.mock.calls[0]
  act(() => {
    emitUpdate('unrelated', 'Ignored')
    emitUpdate(requestId, 'Cod')
    emitUpdate(requestId, 'ing')
  })
  const transcript = within(screen.getByRole('log', { name: 'Conversation' }))
  expect(await transcript.findByText('Coding')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Stop response' })).toBeEnabled()
  await user.click(screen.getByRole('button', { name: 'New chat' }))
  const other = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(other, 'Other draft')
  act(() => emitUpdate(requestId, ' answer'))
  await act(async () => finish())
  act(() => emitUpdate(requestId, 'Late text'))
  expect(other).toHaveValue('Other draft')
  expect(screen.queryByText('Coding answer')).toBeNull()
  expect(bridge.desktopChats.save).toHaveBeenCalledExactlyOnceWith(
    input.chatId, requestId, input.prompt, 'Coding answer', input.model, undefined, undefined,
    { connection: 'chatgpt', mode: 'codex', accountKey },
  )
  await user.click(await screen.findByRole('button', { name: /Keep this draft/ }))
  expect(await screen.findByText('Coding answer')).toBeVisible()
  expect(screen.getByRole('button', { name: /current model/ })).toBeDisabled()
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Another question{Enter}')
  expect(await screen.findByText('Another answer')).toBeVisible()
  expect(screen.getAllByText('Coding answer')).toHaveLength(1)
  expect(send.mock.calls[1][0]).not.toBe(requestId)
  expect(send).toHaveBeenLastCalledWith(expect.any(String), {
    chatId: input.chatId, accountKey, model: 'shared', prompt: 'Another question', previousTurnId: requestId,
  })
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askOllama).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).toHaveBeenCalledTimes(2)
  expect(bridge.desktopChats.generateTitle).not.toHaveBeenCalled()
})

async function startCodex() {
  const desktop = await openChatGPT()
  const { user, menu, draft } = desktop
  const finish: ((text: string) => void)[] = []
  const send = vi.fn<Window['sendCodexMessage']>(() => new Promise(resolve => {
    finish.push(text => resolve({ status: 'success', text }))
  }))
  vi.stubGlobal('sendCodexMessage', send)
  await user.click(menu.getByRole('button', { name: 'Codex' }))
  await user.click(await menu.findByRole('button', { name: 'Coding model' }))
  await user.type(draft, '{Enter}')
  return { ...desktop, finish, send, id: send.mock.calls[0][0] }
}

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
  remount()
  for (const id of ['alpha', 'beta']) {
    await user.click(await screen.findByRole('button', { name: 'Saved ' + id }))
    expect(await screen.findByText('First ' + id)).toBeVisible()
    expect(screen.getByLabelText('Chat connection')).toHaveTextContent('ChatGPT · Codex')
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
  expect(list).not.toHaveBeenCalled()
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

test('skipping a completed Codex animation reveals the full reply without cancelling', async () => {
  localStorage.setItem('redstein.motion', 'enabled')
  const { bridge, finish } = await startCodex()
  const answer = 'Full answer. '.repeat(80).trim()
  await act(async () => finish[0](answer))
  fireEvent.click(screen.getByRole('button', { name: 'Skip animation' }))
  expect(await screen.findByText(answer)).toBeVisible()
  expect(bridge.stopRedstein).not.toHaveBeenCalled()
  expect(screen.queryByText('Stopped')).toBeNull()
})

test('a shorter final answer replaces all previously displayed Codex text', async () => {
  const { user, draft, menu, emitUpdate } = await openChatGPT()
  let finish!: () => void
  const send = vi.fn().mockImplementation(() => new Promise(resolve => {
    finish = () => resolve({ status: 'success', text: 'Corrected' })
  }))
  vi.stubGlobal('sendCodexMessage', send)
  await user.click(menu.getByRole('button', { name: 'Codex' }))
  await user.click(await menu.findByRole('button', { name: 'Coding model' }))
  await user.type(draft, '{Enter}')
  act(() => emitUpdate(send.mock.calls[0][0], 'Preliminary answer'))
  expect(await screen.findByText('Preliminary answer')).toBeVisible()
  await act(async () => finish())
  expect(await screen.findByText('Corrected')).toBeVisible()
  expect(screen.queryByText('Preliminary answer')).toBeNull()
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
