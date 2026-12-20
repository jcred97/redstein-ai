import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { chatGPTTitle } from '../src/chat/session/chatGPTTitle'
import { setupDesktop } from './desktop'

const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
const model = () => screen.findByRole('button', { name: /current model Plan model/ })
const reply = () => screen.findByRole('article', { name: 'Redstein’s reply' })
const stop = () => screen.getByRole('button', { name: 'Stop response' })
const send = () => screen.getByRole('button', { name: 'Send message' })
const idle = () => waitFor(() => expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'false'))

function expectBelowComposer(element: HTMLElement) {
  const form = composer().closest('form')!
  expect(form.previousElementSibling).toHaveClass('composer-tools')
  expect(form.nextElementSibling).toHaveClass('composer-notices')
  expect(form.nextElementSibling).toContainElement(element)
}

async function openChatGPT(speeds: string[] = []) {
  localStorage.setItem('chat.connection', 'chatgpt')
  vi.stubGlobal('chatGPTModelPreference', {
    read: async () => ({ accountKey: 'account-a', model: 'gpt-6.2-sol', efforts: { 'gpt-6.2-sol': 'high' } }),
  })
  vi.stubGlobal('listChatGPTModels', async () => ({
    models: [{ slug: 'gpt-6.2-sol', displayName: 'Plan model', reasoningEfforts: ['medium', 'high'], speeds }],
  }))
  const desktop = setupDesktop()
  await model()
  return desktop
}

function expectIsolated({ bridge }: ReturnType<typeof setupDesktop>, saves = 0) {
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).toHaveBeenCalledTimes(saves)
  expect(bridge.desktopChats.generateTitle).not.toHaveBeenCalled()
  expect(bridge.desktopChats.branch).not.toHaveBeenCalled()
  expect(localStorage.getItem('openai.chatModel')).toBe('gpt-6.2-sol')
}

test('ChatGPT saves the completed turn once with its model and effort, without checkpoints', async () => {
  const desktop = await openChatGPT()
  const { user, planRequests, bridge, emitPlan } = desktop
  expect(screen.queryByText(/saved locally/i)).toBeNull()
  await user.type(composer(), 'My question{Enter}')
  expect(bridge.askChatGPT).toHaveBeenCalledWith(planRequests[0].id, {
    chatId: expect.any(String), accountKey: 'account-a', model: 'gpt-6.2-sol', effort: 'high', prompt: 'My question',
  })
  expect(stop()).toBeEnabled()
  const later = Date.now() + 2000
  const clock = vi.spyOn(Date, 'now').mockReturnValue(later)
  try {
    act(() => emitPlan(0, 'First'))
    const partial = await reply()
    await waitFor(() => expect(partial).toHaveTextContent('First'))
    expectIsolated(desktop)
  } finally {
    clock.mockRestore()
  }
  await act(async () => planRequests[0].resolve({ reply: 'First answer' }))
  await idle()
  act(() => emitPlan(0, 'stale'))
  expect(await reply()).toHaveTextContent(/^First answer$/)
  expect(screen.queryByRole('button', { name: /Edit message|Regenerate reply/ })).toBeNull()
  expect(send()).toBeDisabled()
  expect(await model()).toBeEnabled()
  expect(composer()).toHaveValue('')
  expect(screen.queryByText(/saved locally/i)).toBeNull()
  expect(bridge.desktopChats.save).toHaveBeenCalledWith(
    bridge.askChatGPT.mock.calls[0][1].chatId, planRequests[0].id, 'My question', 'First answer', 'gpt-6.2-sol',
    undefined, undefined, { connection: 'chatgpt', effort: 'high', accountKey: 'account-a' },
  )
  await user.click(screen.getByRole('button', { name: 'New chat' }))
  await model()
  expect(composer()).toHaveValue('')
  expect(planRequests).toHaveLength(1)
  expectIsolated(desktop, 1)
})

test('ChatGPT titles count Unicode code points and preserve whole words at the cutoff', () => {
  const prefix = 'Trip ' + '🚆'.repeat(54)
  expect(chatGPTTitle('  Trip\n\t' + '🚆'.repeat(55))).toBe(prefix + '🚆')
  expect(chatGPTTitle(prefix + ' costs')).toBe(prefix + '…')
  expect(chatGPTTitle('🚆'.repeat(61))).toBe('🚆'.repeat(59) + '…')
})

test('ChatGPT shows a compact title while streaming and keeps a rename across follow-ups and restarts', async () => {
  const desktop = await openChatGPT()
  const { user, planRequests, bridge, chats, remount } = desktop
  const prompt = 'Plan a weekend   in Cebu\nwith an itinerary including transportation costs'
  const title = 'Plan a weekend in Cebu with an itinerary including…'
  const save = bridge.desktopChats.save.getMockImplementation()!
  bridge.desktopChats.save.mockImplementationOnce(async (...args) => {
    const result = await save(...args)
    chats.get(args[0])!.title = title
    return { ...result, title }
  })
  const checkTitle = (name: string) => {
    expect(screen.getByRole('heading', { name })).toHaveAttribute('title', name)
    expect(screen.getByRole('button', { name })).toBeVisible()
  }
  fireEvent.change(composer(), { target: { value: prompt } })
  await user.click(send())
  act(() => desktop.emitPlan(0, 'First'))
  checkTitle(title)
  expect(bridge.askChatGPT.mock.calls[0][1].prompt).toBe(prompt)
  expectIsolated(desktop)
  await act(async () => planRequests[0].resolve({ reply: 'First answer' }))
  await idle()
  checkTitle(title)
  expect(bridge.desktopChats.save.mock.calls[0][2]).toBe(prompt)
  expect(bridge.askChatGPT).toHaveBeenCalledTimes(1)
  expectIsolated(desktop, 1)

  remount()
  await user.click(await screen.findByRole('button', { name: title }))
  expect(await reply()).toHaveTextContent('First answer')
  checkTitle(title)
  const more = within(screen.getByRole('list')).getByRole('button', { name: 'More options for ' + title })
  await user.click(more)
  await user.click(screen.getByRole('button', { name: 'Rename' }))
  const input = screen.getByRole('textbox', { name: 'Chat title' })
  await user.clear(input)
  await user.type(input, 'Cebu trip')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  checkTitle('Cebu trip')
  await user.type(composer(), 'How much?{Enter}')
  checkTitle('Cebu trip')
  await act(async () => planRequests[1].resolve({ reply: 'Second answer' }))
  await idle()
  checkTitle('Cebu trip')
  remount()
  await user.click(await screen.findByRole('button', { name: 'Cebu trip' }))
  expect(await screen.findByText('Second answer')).toBeVisible()
  checkTitle('Cebu trip')
  expect(bridge.askChatGPT).toHaveBeenCalledTimes(2)
  expectIsolated(desktop, 2)
})

test('a ChatGPT save retry reuses the turn without resending or generating an API title', async () => {
  const desktop = await openChatGPT()
  const { user, planRequests, bridge } = desktop
  const save = bridge.desktopChats.save
  save.mockResolvedValueOnce({ error: 'Storage unavailable' })
    .mockResolvedValueOnce({ title: 'Save me', needs_title: true })
  await user.type(composer(), 'Save me{Enter}')
  await act(async () => planRequests[0].resolve({ reply: 'Answer' }))
  await idle()
  const retry = await screen.findByRole('button', { name: 'Retry saving reply' })
  expect(await reply()).toHaveTextContent('Answer')
  expect(screen.getByRole('alert')).toHaveTextContent('Storage unavailable')
  expectBelowComposer(screen.getByRole('alert'))
  expectBelowComposer(retry)
  expect(screen.queryByText(/Saved locally/)).toBeNull()
  await user.type(composer(), 'Follow up{Enter}')
  expect(send()).toBeDisabled()
  await user.click(retry)
  await waitFor(() => expect(send()).toBeEnabled())
  expect(retry).not.toBeInTheDocument()
  expect(save.mock.calls[1]).toEqual(save.mock.calls[0])
  expect(planRequests).toHaveLength(1)
  expectIsolated(desktop, 2)
})

test('a saved project reply reopens after restart without a signed-in account or catalog', async () => {
  const desktop = await openChatGPT()
  const { user, projects, chats, planRequests, bridge, remount } = desktop
  projects.set('trip', 'Travel')
  remount()
  await user.click(await screen.findByRole('button', { name: 'Travel' }))
  await model()
  await user.type(composer(), 'Plan trip{Enter}')
  await act(async () => planRequests[0].resolve({ reply: 'Cebu' }))
  await idle()
  const [chat] = chats.values()
  expect(chat).toMatchObject({
    projectId: 'trip', connection: 'chatgpt', accountKey: 'account-a',
    exchanges: [{ model: 'gpt-6.2-sol', effort: 'high', question: 'Plan trip', reply: 'Cebu' }],
  })
  const discover = vi.fn()
  vi.stubGlobal('listChatGPTModels', discover)
  vi.stubGlobal('chatGPTModelPreference', { read: async () => ({ error: 'Signed out' }) })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Travel' }))
  await user.click(await screen.findByRole('button', { name: 'Plan trip' }))
  expect(await reply()).toHaveTextContent('Cebu')
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(screen.getByText(/GPT-6.2 Sol/)).toBeVisible()
  expect(screen.queryByRole('button', { name: /Regenerate reply|Edit message/ })).toBeNull()
  await user.type(composer(), 'Continue{Enter}')
  expect(send()).toBeDisabled()
  expect(bridge.desktopChats.load).toHaveBeenCalledWith(chat.id)
  expect(discover).not.toHaveBeenCalled()
  expect(planRequests).toHaveLength(1)
  expectIsolated(desktop, 1)
})

test('a reopened chat uses its saved model, effort and previous turn even when preferences change', async () => {
  const desktop = await openChatGPT()
  const { user, chats, planRequests, bridge, remount } = desktop
  await user.type(composer(), 'Remember red{Enter}')
  await act(async () => planRequests[0].resolve({ reply: 'Remembered' }))
  await idle()
  const [chat] = chats.values()
  vi.stubGlobal('chatGPTModelPreference', {
    read: async () => ({ accountKey: 'account-a', model: 'other', efforts: { 'gpt-6.2-sol': 'medium' } }),
  })
  vi.stubGlobal('listChatGPTModels', async () => ({
    models: [
      { slug: 'other', displayName: 'Other model' },
      { slug: 'gpt-6.2-sol', displayName: 'Plan model', reasoningEfforts: ['medium', 'high'] },
    ],
  }))
  remount()
  await screen.findByRole('button', { name: /current model Other model/ })
  await user.click(await screen.findByRole('button', { name: 'Remember red' }))
  expect(await model()).toBeEnabled()
  await user.type(composer(), 'Which color?{Enter}')
  expect(bridge.askChatGPT).toHaveBeenLastCalledWith(planRequests[1].id, {
    chatId: chat.id, accountKey: 'account-a', previousTurnId: planRequests[0].id,
    prompt: 'Which color?', model: 'gpt-6.2-sol', effort: 'high',
  })
  await act(async () => planRequests[1].resolve({ reply: 'Red' }))
  await idle()
  expect(bridge.desktopChats.save).toHaveBeenLastCalledWith(
    chat.id, planRequests[1].id, 'Which color?', 'Red', 'gpt-6.2-sol', undefined, undefined,
    { connection: 'chatgpt', effort: 'high', accountKey: 'account-a', previousTurnId: planRequests[0].id },
  )
  expect(chats.size).toBe(1)
  expect(chat.exchanges.map(turn => turn.reply)).toEqual(['Remembered', 'Red'])
  expectIsolated(desktop, 2)
})

async function reopenChat(accountKey: string | null) {
  vi.stubGlobal('chatGPTSignIn', { account: async () => ({ email: 'alex@example.com', name: 'Alex', planAccess: true }) })
  const desktop = await openChatGPT()
  desktop.chats.set('saved', {
    id: 'saved', title: 'Saved chat', provider: 'openai', connection: 'chatgpt', mode: 'chat', accountKey,
    exchanges: [{ id: 'initial', model: 'gpt-6.2-sol', effort: 'high', question: 'First', reply: 'Original' }],
  })
  desktop.remount()
  await desktop.user.click(await screen.findByRole('button', { name: 'Saved chat' }))
  expect(await reply()).toHaveTextContent('Original')
  return desktop
}

test('a linked ChatGPT chat switches models for the next turn and reopens with that model and effort', async () => {
  const desktop = await reopenChat('account-a')
  const { user, bridge, planRequests, remount, chats } = desktop
  const save = vi.fn()
  vi.stubGlobal('chatGPTModelPreference', {
    read: async () => ({ accountKey: 'account-a', model: 'gpt-6.2-sol', efforts: { 'gpt-6.2-astra': 'low' } }),
    save,
  })
  vi.stubGlobal('listChatGPTModels', async () => ({ models: [
    { slug: 'gpt-6.2-sol', displayName: 'Plan model', reasoningEfforts: ['medium', 'high'] },
    { slug: 'gpt-6.2-astra', displayName: 'Astra', reasoningEfforts: ['low', 'medium', 'high'] },
  ] }))
  await user.type(composer(), 'Continue')
  await user.click(await model())
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(menu.getByText('Select model')).toBeVisible()
  const providers = within(menu.getByRole('group', { name: 'AI providers' }))
  const openAI = providers.getByRole('button', { name: 'ChatGPT', pressed: true })
  await user.click(providers.getByRole('button', { name: 'Anthropic (preview)' }))
  expect(menu.getByRole('button', { name: 'Claude Sonnet' })).toBeDisabled()
  await user.click(providers.getByRole('button', { name: 'Google (preview)' }))
  expect(menu.getByRole('button', { name: 'Gemini Flash' })).toBeDisabled()
  await user.click(openAI)
  const connections = within(menu.getByRole('group', { name: 'ChatGPT connection' }))
  expect(connections.getByRole('button', { name: 'ChatGPT', pressed: true })).toBeVisible()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  await waitFor(() => expect(menu.getByRole('button', { name: 'Astra' })).toBeEnabled())
  await user.click(menu.getByRole('button', { name: 'Astra' }))
  expect(composer()).toHaveValue('Continue')
  expect(screen.queryByRole('note')).toBeNull()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Intelligence level, Low' }))
  await user.click(screen.getByRole('button', { name: 'Medium' }))
  expect(save).not.toHaveBeenCalled()
  await user.click(send())
  expect(bridge.askChatGPT).toHaveBeenCalledWith(planRequests[0].id, {
    chatId: 'saved', previousTurnId: 'initial', accountKey: 'account-a',
    prompt: 'Continue', model: 'gpt-6.2-astra', effort: 'medium',
  })
  const notice = 'Model changed from GPT-6.2 Sol to GPT-6.2 Astra.'
  expect(screen.getByRole('note')).toHaveTextContent(notice)
  expect(screen.getByRole('button', { name: /current model Astra/ })).toBeDisabled()
  await act(async () => planRequests[0].resolve({ reply: 'Continued' }))
  await idle()
  expect(chats.get('saved')?.exchanges.map(turn => turn.model)).toEqual(['gpt-6.2-sol', 'gpt-6.2-astra'])
  remount()
  await model()
  await user.click(await screen.findByRole('button', { name: 'Saved chat' }))
  expect(await screen.findByRole('button', { name: /current model Astra/ })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Intelligence level, Medium' })).toBeEnabled()
  expect(screen.getByRole('note')).toHaveTextContent(notice)
  expectIsolated(desktop, 1)
})

test('a missing saved model can be refreshed without switching model, account or resending', async () => {
  const desktop = await reopenChat('account-a')
  const { user, bridge, planRequests } = desktop
  const discover = vi.fn<Window['listChatGPTModels']>()
    .mockResolvedValueOnce({ models: [{ slug: 'other', displayName: 'Other' }] })
    .mockResolvedValueOnce({ models: [{ slug: 'gpt-6.2-sol', displayName: 'Plan model' }] })
  vi.stubGlobal('listChatGPTModels', discover)
  const failure = { reason: 'model-unavailable', error: 'This ChatGPT model is currently unavailable.' }
  await user.type(composer(), 'Continue{Enter}')
  await act(async () => planRequests[0].resolve(failure))
  expect(send()).toBeDisabled()
  const refresh = await screen.findByRole('button', { name: 'Refresh models' })
  expectBelowComposer(refresh)
  expectBelowComposer(screen.getByText(failure.error))
  await user.click(refresh)
  expect(await screen.findByText(failure.error)).toBeVisible()
  expect(send()).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Manage usage' })).toBeNull()
  await user.click(await screen.findByRole('button', { name: 'Refresh models' }))
  expect(await model()).toBeEnabled()
  expect(discover).toHaveBeenLastCalledWith(true)
  expect(composer()).toHaveValue('Continue')
  expect(send()).toBeEnabled()
  expect(bridge.askChatGPT).toHaveBeenCalledTimes(1)
  expectIsolated(desktop)
})

test('an unavailable ChatGPT model can be replaced without resending the draft', async () => {
  const desktop = await reopenChat('account-a')
  const { user, planRequests, bridge } = desktop
  vi.stubGlobal('listChatGPTModels', async () => ({ models: [{ slug: 'other', displayName: 'Other' }] }))
  await user.type(composer(), 'Continue{Enter}')
  const failure = { reason: 'model-unavailable', error: 'Model unavailable.' }
  await act(async () => planRequests[0].resolve(failure))
  expect(send()).toBeDisabled()
  await user.click(await model())
  await user.click(await screen.findByRole('button', { name: 'Other' }))
  expect(composer()).toHaveValue('Continue')
  expect(send()).toBeEnabled()
  expect(screen.queryByRole('button', { name: 'Refresh models' })).toBeNull()
  expect(screen.queryByRole('button', { name: /Intelligence level,/ })).toBeNull()
  expect(bridge.askChatGPT).toHaveBeenCalledTimes(1)
  expectIsolated(desktop)
})

test('an exhausted allowance preserves a streamed draft and opens usage settings only on demand', async () => {
  const desktop = await reopenChat('account-a')
  const { user, bridge, emitPlan, planRequests } = desktop
  const open = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
  vi.stubGlobal('openChatGPTUsage', open)
  const failure = { reason: 'usage-limit', error: 'You’ve reached a ChatGPT usage limit. Try again later.' }
  await user.type(composer(), 'Continue{Enter}')
  act(() => emitPlan(0, 'Partial'))
  expect(await screen.findByText('Partial')).toBeVisible()
  await act(async () => planRequests[0].resolve(failure))
  expect(await screen.findByRole('alert')).toHaveTextContent(failure.error)
  expect(screen.queryByText('Partial')).toBeNull()
  expect(await reply()).toHaveTextContent('Original')
  expect(composer()).toHaveValue('Continue')
  expect(open).not.toHaveBeenCalled()
  const manage = screen.getByRole('button', { name: 'Manage usage' })
  expectBelowComposer(screen.getByRole('alert'))
  expectBelowComposer(manage)
  await user.click(manage)
  expect(await screen.findByText(/Could not open ChatGPT usage settings/)).toBeVisible()
  await user.click(manage)
  expect(open).toHaveBeenCalledTimes(2)
  expect(screen.queryByText(/Could not open ChatGPT usage settings/)).toBeNull()
  expect(bridge.askChatGPT).toHaveBeenCalledTimes(1)
  expectIsolated(desktop)
  await user.click(send())
  expect(screen.queryByRole('button', { name: 'Manage usage' })).toBeNull()
  await act(async () => planRequests[1].resolve({ reply: 'Complete' }))
  await idle()
  expectIsolated(desktop, 1)
})

test('opening a linked chat’s picker after an account switch blocks the new catalog and preserves the draft', async () => {
  const desktop = await reopenChat('account-a')
  const { user, bridge } = desktop
  await user.type(composer(), 'Keep this draft')
  expect(send()).toBeEnabled()
  const discover = vi.fn().mockResolvedValue({ models: [{ slug: 'other', displayName: 'Other' }] })
  vi.stubGlobal('listChatGPTModels', discover)
  vi.stubGlobal('chatGPTModelPreference', { read: async () => ({ accountKey: 'account-b', model: 'other' }) })
  await user.click(await model())
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(await menu.findByText(/This chat uses another ChatGPT account/)).toBeVisible()
  expect(discover).not.toHaveBeenCalled()
  expect(send()).toBeDisabled()
  expect(composer()).toHaveValue('Keep this draft')
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.desktopChats.bindChatGPT).not.toHaveBeenCalled()
  expectIsolated(desktop)
})

test('another account can read local replies but cannot rebind or send the conversation', async () => {
  const desktop = await reopenChat('account-b')
  expect(await screen.findByText(/This chat uses another ChatGPT account/)).toBeVisible()
  expect(screen.getByRole('button', { name: /current model/ })).toBeDisabled()
  expect(screen.queryByRole('button', { name: 'Continue with this account' })).toBeNull()
  await desktop.user.type(composer(), 'Continue{Enter}')
  expect(send()).toBeDisabled()
  expect(desktop.bridge.desktopChats.bindChatGPT).not.toHaveBeenCalled()
  expect(desktop.planRequests).toHaveLength(0)
  expectIsolated(desktop)
})

test('an older unbound chat requires confirmation before a follow-up and stays bound on reopen', async () => {
  const desktop = await reopenChat(null)
  const { user, bridge, remount } = desktop
  const confirm = await screen.findByRole('button', { name: 'Continue with this account' })
  expect(await model()).toBeDisabled()
  expect(screen.getByText(/alex@example.com/)).toHaveTextContent(/share this chat’s history/)
  await user.type(composer(), 'Continue{Enter}')
  expect(send()).toBeDisabled()
  expect(bridge.desktopChats.bindChatGPT).not.toHaveBeenCalled()
  await user.click(confirm)
  expect(bridge.desktopChats.bindChatGPT).toHaveBeenCalledWith('saved', 'account-a', 'initial')
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  remount()
  await user.click(await screen.findByRole('button', { name: 'Saved chat' }))
  await reply()
  await model()
  expect(screen.queryByRole('button', { name: 'Continue with this account' })).toBeNull()
  await user.type(composer(), 'Next{Enter}')
  expect(bridge.askChatGPT).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    chatId: 'saved', accountKey: 'account-a', previousTurnId: 'initial', prompt: 'Next',
  }))
  expectIsolated(desktop)
})

test('a rejected account link leaves history readable and sending blocked', async () => {
  const desktop = await reopenChat(null)
  const { user, bridge } = desktop
  bridge.desktopChats.bindChatGPT.mockResolvedValueOnce({ error: 'Account changed' })
  await user.click(await screen.findByRole('button', { name: 'Continue with this account' }))
  expect(await screen.findByText(/Could not link this chat/)).toBeVisible()
  await user.type(composer(), 'Next{Enter}')
  expect(send()).toBeDisabled()
  expect(await reply()).toHaveTextContent('Original')
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expectIsolated(desktop)
})

test('a stopped follow-up stays visible but the next request references the last completed turn', async () => {
  const desktop = await reopenChat('account-a')
  const { user, planRequests, emitPlan, bridge } = desktop
  await model()
  await user.type(composer(), 'Pause{Enter}')
  act(() => emitPlan(0, 'Incomplete'))
  await screen.findByText('Incomplete')
  await user.click(stop())
  expectBelowComposer(await screen.findByText(/excluded from follow-ups/))
  await user.type(composer(), 'Continue{Enter}')
  expect(bridge.askChatGPT).toHaveBeenLastCalledWith(planRequests[1].id, {
    chatId: 'saved', accountKey: 'account-a', previousTurnId: 'initial',
    prompt: 'Continue', model: 'gpt-6.2-sol', effort: 'high',
  })
  await act(async () => planRequests[1].resolve({ reply: 'Finished' }))
  await idle()
  expect(screen.getByText('Incomplete')).toBeVisible()
  expect(desktop.chats.get('saved')?.exchanges.map(turn => turn.reply)).toEqual(['Original', 'Finished'])
  expectIsolated(desktop, 1)
})

test('stopping before visible text restores the exact draft and permits a fresh request', async () => {
  const desktop = await openChatGPT()
  const { user, bridge, planRequests, emitPlan } = desktop
  const draft = '  Keep these spaces  '
  await user.type(composer(), draft + '{Enter}')
  await user.click(stop())
  expect(bridge.stopRedstein).toHaveBeenCalledWith(planRequests[0].id)
  expect(composer()).toHaveValue(draft)
  expect(screen.queryByRole('article', { name: 'Your message' })).toBeNull()
  expect(planRequests).toHaveLength(1)
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  expect(planRequests[1].id).not.toBe(planRequests[0].id)
  act(() => emitPlan(0, 'stale'))
  await act(async () => planRequests[0].resolve({ error: 'Cancelled' }))
  expect(screen.queryByRole('alert')).toBeNull()
  expect(stop()).toBeEnabled()
  await act(async () => planRequests[1].resolve({ reply: 'Fresh' }))
  await idle()
  expect(await reply()).toHaveTextContent(/^Fresh$/)
  expectIsolated(desktop, 1)
})

test('a failed stop keeps the visible partial reply and reports the cancellation failure', async () => {
  const desktop = await openChatGPT()
  const { user, bridge, planRequests, emitPlan } = desktop
  bridge.stopRedstein.mockRejectedValueOnce(new Error('private'))
  await user.type(composer(), 'Stop me{Enter}')
  act(() => emitPlan(0, 'Visible'))
  const partial = await reply()
  await waitFor(() => expect(partial).toHaveTextContent(/^Visible$/))
  await user.click(stop())
  expect(await screen.findByRole('alert')).toHaveTextContent('The cancellation could not be confirmed.')
  await act(async () => planRequests[0].resolve({ reply: 'Should never display' }))
  expect(await reply()).toHaveTextContent(/^Visible$/)
  expectIsolated(desktop)
})

test('skipping the animation after ChatGPT completion shows the whole reply without cancelling', async () => {
  localStorage.setItem('redstein.motion', 'enabled')
  const desktop = await openChatGPT()
  const { user, bridge, planRequests } = desktop
  await user.type(composer(), 'Long answer{Enter}')
  const answer = 'Full answer. '.repeat(80).trim()
  await act(async () => planRequests[0].resolve({ reply: answer }))
  fireEvent.click(screen.getByRole('button', { name: 'Skip animation' }))
  expect(await reply()).toHaveTextContent(answer)
  expect(bridge.stopRedstein).not.toHaveBeenCalled()
  expect(screen.queryByText('Stopped')).toBeNull()
  expectIsolated(desktop, 1)
})

test('a ChatGPT context error restores the exact follow-up draft and lets a shorter retry use the saved history', async () => {
  const desktop = await reopenChat('account-a')
  const { user, planRequests, bridge, emitPlan } = desktop
  const draft = '  Explain this\nin more detail.  '
  const error = 'This message and the conversation are too long. Shorten your message or start a new chat.'
  fireEvent.change(composer(), { target: { value: draft } })
  await user.click(send())
  act(() => emitPlan(0, 'Partial'))
  expect(await screen.findByText('Partial')).toBeVisible()
  await act(async () => planRequests[0].resolve({ error }))
  expect(await screen.findByRole('alert')).toHaveTextContent(error)
  expect(composer()).toHaveValue(draft)
  expect(await reply()).toHaveTextContent('Original')
  expect(screen.queryByText('Partial')).toBeNull()
  expect(planRequests).toHaveLength(1)
  expectIsolated(desktop)

  await user.clear(composer())
  expect(screen.queryByRole('alert')).toBeNull()
  await user.type(composer(), 'Why?{Enter}')
  expect(bridge.askChatGPT).toHaveBeenLastCalledWith(planRequests[1].id, expect.objectContaining({
    chatId: 'saved', previousTurnId: 'initial', accountKey: 'account-a', prompt: 'Why?',
  }))
  await act(async () => planRequests[1].resolve({ reply: 'Short answer' }))
  await idle()
  expect(screen.getByText('Short answer')).toBeVisible()
  expect(planRequests).toHaveLength(2)
  expectIsolated(desktop, 1)
})

test('interrupted ChatGPT text is removed and a manual retry ignores late deltas', async () => {
  const desktop = await openChatGPT()
  const { user, planRequests, emitPlan } = desktop
  await user.type(composer(), 'Try again')
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  act(() => emitPlan(0, 'Partial'))
  const partial = await reply()
  await waitFor(() => expect(partial).toHaveTextContent('Partial'))
  await act(async () => planRequests[0].resolve({ error: 'ChatGPT stream interrupted.' }))
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.queryByText('Partial')).toBeNull()
  expect(composer()).toHaveValue('Try again')
  expectIsolated(desktop)
  expect(planRequests).toHaveLength(1)
  await user.type(composer(), '{Enter}')
  expect(planRequests[1].id).not.toBe(planRequests[0].id)
  act(() => { emitPlan(0, 'stale'); emitPlan(1, 'Fresh') })
  const next = await reply()
  await waitFor(() => expect(next).toHaveTextContent(/^Fresh$/))
  await act(async () => planRequests[1].resolve({ reply: 'Fresh' }))
  expectIsolated(desktop, 1)
})

test('direct ChatGPT measures through completion before animation and keeps statistics in memory', async () => {
  localStorage.setItem('redstein.motion', 'enabled')
  const { user, planRequests, emitPlan, remount } = await openChatGPT(['fast'])
  await user.click(screen.getByRole('button', { name: 'Speed, Normal' }))
  await user.click(screen.getByRole('button', { name: 'Fast' }))
  const clock = vi.spyOn(performance, 'now').mockReturnValue(1000)
  try {
    await user.type(composer(), 'Measure{Enter}')
    act(() => emitPlan(0, ''))
    clock.mockReturnValue(3000)
    act(() => emitPlan(0, 'Hello'))
    clock.mockReturnValue(6000)
    const result = { reply: 'Hello'.repeat(100), outputTokens: 120, reportedSpeed: 'standard' as const }
    await act(async () => planRequests[0].resolve(result))
    expect(screen.queryByLabelText('Reply statistics')).toBeNull()
    clock.mockReturnValue(12000)
    fireEvent.click(screen.getByRole('button', { name: 'Skip animation' }))
  } finally {
    clock.mockRestore()
  }
  await idle()
  expect(screen.getByLabelText('Reply statistics')).toHaveTextContent(
    '≈24 tokens/s · 120 output tokens · 2.0 s to first token · 5.0 s total · Fast requested · Standard used',
  )
  remount()
  await user.click(await screen.findByRole('button', { name: 'Measure' }))
  expect(await reply()).toHaveTextContent('Hello')
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
})

test('simultaneous ChatGPT replies keep their own statistics across navigation', async () => {
  const { user, planRequests, emitPlan } = await openChatGPT()
  await user.type(composer(), 'First chat{Enter}')
  await user.click(screen.getByRole('button', { name: 'New chat' }))
  await model()
  await user.type(composer(), 'Second chat{Enter}')
  act(() => { emitPlan(0, 'One'); emitPlan(1, 'Two') })
  const first = { reply: 'One', outputTokens: 31, reportedSpeed: 'standard' as const }
  const second = { reply: 'Two', outputTokens: 72, reportedSpeed: 'fast' as const }
  await act(async () => planRequests[1].resolve(second))
  await idle()
  await act(async () => planRequests[0].resolve(first))
  expect(screen.getByLabelText('Reply statistics')).toHaveTextContent(/72 output tokens .* Fast used/)
  await user.click(await screen.findByRole('button', { name: 'First chat' }))
  await idle()
  expect(await reply()).toHaveTextContent(/^One$/)
  expect(screen.getByLabelText('Reply statistics')).toHaveTextContent(/31 output tokens .* Standard used/)
  await user.click(await screen.findByRole('button', { name: 'Second chat' }))
  expect(await reply()).toHaveTextContent(/^Two$/)
  expect(screen.getByLabelText('Reply statistics')).toHaveTextContent(/72 output tokens .* Fast used/)
})

test('stopping one chat keeps it temporary while the completed background reply persists', async () => {
  const desktop = await openChatGPT()
  const { user, planRequests, emitPlan, remount } = desktop
  await user.type(composer(), 'First prompt{Enter}')
  await user.click(screen.getByRole('button', { name: 'New chat' }))
  await model()
  await user.type(composer(), 'Second prompt{Enter}')
  act(() => { emitPlan(0, 'One'); emitPlan(1, 'Two') })
  const second = await reply()
  await waitFor(() => expect(second).toHaveTextContent(/^Two$/))
  const button = stop()
  act(() => {
    emitPlan(1, ' buffered')
    fireEvent.click(button)
  })
  await idle()
  expect(desktop.bridge.stopRedstein.mock.calls).toEqual([[planRequests[1].id]])
  expect(screen.getByText('Stopped')).toBeVisible()
  expectIsolated(desktop)
  expect(await reply()).toHaveTextContent(/^Two$/)
  act(() => emitPlan(1, 'late'))
  const completed = { reply: 'One', outputTokens: 42 }
  await act(async () => planRequests[0].resolve(completed))
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  await user.click(await screen.findByRole('button', { name: 'First prompt' }))
  await idle()
  expect(await reply()).toHaveTextContent(/^One$/)
  expect(screen.getByLabelText('Reply statistics')).toHaveTextContent('42 output tokens')
  expect(screen.getByLabelText('Reply statistics')).toHaveTextContent('Normal requested · Unreported')
  await act(async () => planRequests[1].resolve({ reply: 'Two buffered and late' }))
  await user.click(await screen.findByRole('button', { name: /Second prompt/ }))
  expect(await reply()).toHaveTextContent(/^Two$/)
  expect(screen.getByText('Stopped')).toBeVisible()
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  remount()
  await model()
  expect(await screen.findByRole('button', { name: 'First prompt' })).toBeVisible()
  expect(screen.queryByText(/Second prompt/)).toBeNull()
  expectIsolated(desktop, 1)
})
