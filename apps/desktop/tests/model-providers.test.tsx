import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const connections = () => within(screen.getByRole('group', { name: 'ChatGPT connection' }))

const planCatalog = { models: [
  { slug: 'gpt-6.2-astra', displayName: 'Shared model' },
  { slug: 'plan-only', displayName: 'Plan model' },
] }

const sharedPlanModel = {
  ...planCatalog.models[0],
  reasoningEfforts: ['minimal', 'medium', 'high'],
  defaultReasoningEffort: 'high',
}

function setupChatGPT() {
  const account = vi.fn<Window['chatGPTSignIn']['account']>().mockResolvedValue({
    name: null, email: null, planAccess: true,
  })
  const discover = vi.fn<Window['listChatGPTModels']>().mockResolvedValue(planCatalog)
  let accountKey = 'account-a'
  const preferences = new Map<string, string>()
  const efforts = new Map<string, Record<string, string>>()
  const read = vi.fn<Window['chatGPTModelPreference']['read']>(async () => ({
    accountKey, model: preferences.get(accountKey) ?? null,
    efforts: efforts.get(accountKey),
  }))
  const save = vi.fn<Window['chatGPTModelPreference']['save']>(async (key, model, effort) => {
    if (key !== accountKey) return { error: 'Account changed' }
    preferences.set(key, model)
    if (effort) efforts.set(key, { ...efforts.get(key), [model]: effort })
    return { ok: true as const }
  })
  vi.stubGlobal('chatGPTModelPreference', { read, save })
  vi.stubGlobal('chatGPTSignIn', { account })
  vi.stubGlobal('listChatGPTModels', discover)
  return { account, discover, save, switchAccount: (key: string) => { accountKey = key } }
}

async function openPicker(message = '') {
  const desktop = setupDesktop()
  if (message) await desktop.user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), message)
  const trigger = await screen.findByRole('button', { name: 'Select model, current model GPT-6.2 Sol' })
  await desktop.user.click(trigger)
  const picker = screen.getByRole('group', { name: 'Select model' })
  return { ...desktop, trigger, picker, menu: within(picker) }
}

test('ChatGPT search and Enter select the plan without sending or changing API preferences for a shared slug', async () => {
  const { discover, save } = setupChatGPT()
  localStorage.setItem('openai.reasoningEffort.gpt-6.2-sol', 'high')
  const { user, trigger, bridge, menu } = await openPicker('Keep this draft')
  bridge.listOpenAIModels.mockClear()
  expect(discover).not.toHaveBeenCalled()
  expect(connections().getAllByRole('button').map(button => button.textContent)).toEqual(['ChatGPT', 'API'])
  const api = connections().getByRole('button', { name: 'API', pressed: true })
  const search = menu.getByRole('searchbox')
  await user.type(search, 'sol')
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  expect(search).toHaveValue('')
  expect(connections().getByRole('button', { name: 'ChatGPT', pressed: true })).toBeVisible()
  expect(await menu.findByRole('button', { name: 'Plan model' })).toBeEnabled()
  expect(menu.queryByText(/saved locally/i)).toBeNull()
  await user.type(search, 'SHARED')
  expect(menu.queryByRole('button', { name: 'Plan model' })).toBeNull()
  await user.clear(search)
  await user.type(search, 'astra{Enter}')
  await waitFor(() => expect(save).toHaveBeenCalledWith('account-a', 'gpt-6.2-astra'))
  expect(trigger).toHaveAccessibleName('Select model, current model Shared model')
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Attach files' })).toBeEnabled()
  expect(screen.getByLabelText('Choose attachments')).toHaveAttribute('accept', '.png,.jpg,.jpeg,.webp')
  expect(screen.queryByRole('button', { name: /Intelligence level,/ })).toBeNull()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(bridge.desktopChats.generateTitle).not.toHaveBeenCalled()
  expect(bridge.desktopChats.branch).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  await user.click(trigger)
  await user.click(api)
  expect(search).toHaveValue('')
  expect(menu.getByRole('button', { name: 'GPT-6.2 Astra', pressed: false })).toBeEnabled()
  await user.click(menu.getByRole('button', { name: 'GPT-6.2 Sol' }))
  expect(trigger).toHaveAccessibleName('Select model, current model GPT-6.2 Sol')
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Intelligence level, High' })).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Keep this draft')
  expect(localStorage.getItem('openai.chatModel')).toBe('gpt-6.2-sol')
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('Ask hides Speed when switching to a model without faster speeds', async () => {
  const { user, bridge, remount } = setupDesktop()
  bridge.listOpenAIModels.mockResolvedValue({
    models: ['gpt-6.2-sol', 'gpt-6.2-astra'], reasoning_efforts: {},
    speed_tiers: { 'gpt-6.2-sol': ['fast'] },
  })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Speed, Normal' }))
  await user.click(screen.getByRole('button', { name: 'Fast' }))
  await user.click(screen.getByRole('button', { name: /current model GPT-6.2 Sol/ }))
  await user.click(screen.getByRole('button', { name: 'GPT-6.2 Astra' }))
  expect(screen.queryByRole('button', { name: /^Speed,/ })).toBeNull()
  expect(screen.queryByRole('group', { name: 'Speed' })).toBeNull()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('Ask enables only advertised ChatGPT speeds and sends speed separately from intelligence', async () => {
  const { discover } = setupChatGPT()
  discover.mockResolvedValue({ models: [{ ...sharedPlanModel, speeds: ['fast'] }] })
  const { user, bridge, menu } = await openPicker('Keep my level')
  expect(screen.queryByRole('button', { name: /^Speed,/ })).toBeNull()
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  await user.click(await menu.findByRole('button', { name: 'Shared model' }))
  await user.click(await screen.findByRole('button', { name: 'Speed, Normal' }))
  expect(screen.getByRole('button', { name: 'Ultrafast' })).toBeDisabled()
  screen.getByRole('button', { name: 'Fast' }).focus()
  await user.keyboard('{ArrowDown}')
  expect(screen.getByRole('button', { name: 'Normal' })).toHaveFocus()
  await user.click(screen.getByRole('button', { name: 'Fast' }))
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  await waitFor(() => expect(bridge.askChatGPT).toHaveBeenCalledWith(expect.any(String),
    expect.objectContaining({ speed: 'fast', effort: 'high', model: 'gpt-6.2-astra' })))
  expect(screen.getByRole('button', { name: 'Speed, Fast' })).toBeDisabled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('Ask keeps the ChatGPT draft and effort when an advertised speed is rejected and removed', async () => {
  const { discover } = setupChatGPT()
  discover.mockResolvedValue({ models: [{ ...sharedPlanModel, speeds: ['fast', 'ultrafast'] }] })
  const { user, menu, bridge, planRequests, trigger } = await openPicker('Keep my draft')
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  await user.click(await menu.findByRole('button', { name: 'Shared model' }))
  await user.click(screen.getByRole('button', { name: 'Speed, Normal' }))
  await user.click(screen.getByRole('button', { name: 'Ultrafast' }))
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  await waitFor(() => expect(planRequests).toHaveLength(1))
  expect(bridge.askChatGPT).toHaveBeenCalledWith(expect.any(String),
    expect.objectContaining({ model: sharedPlanModel.slug, effort: 'high', speed: 'ultrafast' }))
  const failure = { reason: 'speed-unavailable', error: 'This speed is unavailable.' }
  await act(async () => planRequests[0].resolve(failure))
  expect(await screen.findByText(failure.error)).toBeVisible()

  discover.mockResolvedValue({ models: [{ ...sharedPlanModel, speeds: ['fast'] }] })
  await user.click(screen.getByRole('button', { name: 'Refresh models' }))
  await user.click(await screen.findByRole('button', { name: 'Speed, Normal' }))
  expect(screen.getByRole('button', { name: 'Ultrafast' })).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Fast' })).toBeEnabled()
  expect(trigger).toHaveAccessibleName('Select model, current model Shared model')
  expect(screen.getByRole('button', { name: 'Intelligence level, High' })).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Keep my draft')
  expect(bridge.askChatGPT).toHaveBeenCalledOnce()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('Ask sends Ultrafast on the explicit API connection and remembers it for that model', async () => {
  const { user, bridge, remount, emit, requests } = setupDesktop()
  bridge.listOpenAIModels.mockResolvedValue({
    models: ['gpt-6.2-sol'], reasoning_efforts: { 'gpt-6.2-sol': ['medium'] },
    speed_tiers: { 'gpt-6.2-sol': ['fast', 'ultrafast'] },
  })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Speed, Normal' }))
  await user.click(screen.getByRole('button', { name: 'Ultrafast' }))
  remount()
  expect(await screen.findByRole('button', { name: 'Speed, Ultrafast' })).toBeEnabled()
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Go{Enter}')
  await waitFor(() => expect(bridge.askRedstein).toHaveBeenCalledWith('Go', expect.any(String), expect.any(String),
    'gpt-6.2-sol', 'medium', undefined, 'ultrafast'))
  act(() => emit(0, 'API'))
  await screen.findByText('API')
  expect(screen.queryByLabelText('Reply statistics')).toBeNull()
  await act(async () => requests[0].resolve({ reply: 'API answer', outputTokens: 35, reportedSpeed: 'standard' }))
  expect(await screen.findByLabelText('Reply statistics')).toHaveTextContent(/≈\d+ tok\/s · 35 tokens/)
  expect(bridge.desktopChats.save.mock.lastCall?.[7]).toEqual({ connection: 'openai-api', effort: 'medium' })
})

test('switching an attached API draft to ChatGPT requires removing files before sending', async () => {
  setupChatGPT()
  const { user, bridge, menu } = await openPicker('Keep this draft')
  await user.upload(screen.getByLabelText('Choose attachments'), new File(['private'], 'notes.md'))
  await screen.findByText('notes.md')
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  await user.click(await menu.findByRole('button', { name: 'Plan model' }))
  expect(screen.getByText(/Remove attachments to send with ChatGPT/)).toBeVisible()
  expect(screen.getByText(/Remove attachments to send with ChatGPT/).closest('form')).toBeNull()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  const draft = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(draft, '{Enter}')
  fireEvent.submit(draft.closest('form')!)
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Remove notes.md' }))
  expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
  expect(draft).toHaveValue('Keep this draft')
})

async function openPlanIntelligence() {
  const plan = setupChatGPT()
  plan.discover.mockResolvedValue({ models: [sharedPlanModel] })
  const desktop = await openPicker('Keep this draft')
  const { user, bridge, menu } = desktop
  bridge.listOpenAIModels.mockClear()
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  await user.click(await menu.findByRole('button', { name: 'Shared model' }))
  await user.click(await screen.findByRole('button', { name: 'Intelligence level, High' }))
  return { ...plan, ...desktop }
}

test('ChatGPT remembers intelligence across restarts independently of the API for a shared model', async () => {
  const apiEffortKey = 'openai.reasoningEffort.gpt-6.2-astra'
  localStorage.setItem(apiEffortKey, 'medium')
  const { user, bridge, save, remount } = await openPlanIntelligence()
  const levels = within(screen.getByRole('group', { name: 'Intelligence level' }))
  expect(levels.getAllByRole('button')).toHaveLength(3)
  expect(levels.getByRole('button', { name: 'High', pressed: true })).toBeVisible()
  await user.click(levels.getByRole('button', { name: 'Minimal' }))
  await waitFor(() => expect(save).toHaveBeenLastCalledWith('account-a', sharedPlanModel.slug, 'minimal'))
  expect(screen.getByRole('button', { name: 'Intelligence level, Minimal' })).toBeVisible()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
  const draft = screen.getByRole('textbox', { name: 'Message Redstein' })
  expect(draft).toHaveValue('Keep this draft')
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  remount()
  expect(await screen.findByRole('button', { name: 'Intelligence level, Minimal' })).toBeVisible()
  expect(localStorage.getItem(apiEffortKey)).toBe('medium')
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('a failed ChatGPT intelligence save restores the previous level and allows a retry', async () => {
  const { user, save } = await openPlanIntelligence()
  await user.click(screen.getByRole('button', { name: 'Minimal' }))
  await user.click(screen.getByRole('button', { name: 'Intelligence level, Minimal' }))
  save.mockRejectedValueOnce(new Error('private details'))
  await user.click(screen.getByRole('button', { name: 'Medium' }))
  const error = /Could not save your ChatGPT intelligence level/
  expect(await screen.findByText(error)).toBeVisible()
  expect(screen.queryByText(/private details/)).toBeNull()
  await user.click(screen.getByRole('button', { name: 'Intelligence level, Minimal' }))
  await user.click(screen.getByRole('button', { name: 'Medium' }))
  expect(save).toHaveBeenLastCalledWith('account-a', sharedPlanModel.slug, 'medium')
  expect(screen.getByRole('button', { name: 'Intelligence level, Medium' })).toBeVisible()
  expect(screen.queryByText(error)).toBeNull()
})

test('refresh updates the selected ChatGPT model’s levels and hides intelligence when metadata disappears', async () => {
  const { user, menu, trigger, discover } = await openPlanIntelligence()
  await user.click(screen.getByRole('button', { name: 'Minimal' }))
  await user.click(trigger)
  discover.mockResolvedValue({ models: [{ ...sharedPlanModel, reasoningEfforts: ['medium', 'high'] }] })
  await user.click(menu.getByRole('button', { name: 'Refresh' }))
  expect(await screen.findByRole('button', { name: 'Intelligence level, High' })).toBeVisible()
  discover.mockResolvedValue(planCatalog)
  await user.click(menu.getByRole('button', { name: 'Refresh' }))
  await waitFor(() => expect(screen.queryByRole('button', { name: /Intelligence level,/ })).toBeNull())
  expect(trigger).toHaveAccessibleName('Select model, current model Shared model')
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
})

test('a rejected intelligence level can refresh through a catalog outage without losing the draft', async () => {
  const { user, discover, bridge, planRequests } = await openPlanIntelligence()
  await user.click(screen.getByRole('button', { name: 'Minimal' }))
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  const failure = { reason: 'effort-unavailable', error: 'This intelligence level is unavailable.' }
  await act(async () => planRequests[0].resolve(failure))
  expect(await screen.findByText(failure.error)).toBeVisible()
  discover.mockResolvedValueOnce({ error: 'private' })
    .mockResolvedValueOnce({ models: [{ ...sharedPlanModel, reasoningEfforts: ['medium', 'high'] }] })
  await user.click(screen.getByRole('button', { name: 'Refresh models' }))
  expect(await screen.findByText('Could not load ChatGPT models.')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByRole('button', { name: 'Intelligence level, High' })).toBeVisible()
  expect(discover).toHaveBeenLastCalledWith(true)
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Keep this draft')
  expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
  expect(bridge.askChatGPT).toHaveBeenCalledTimes(1)
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('new chats restore only the current account’s ChatGPT preference after restart', async () => {
  const { switchAccount, save, discover } = setupChatGPT()
  const { user, bridge, menu, remount } = await openPicker()
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  await user.click(await menu.findByRole('button', { name: 'Plan model' }))
  await waitFor(() => expect(save).toHaveBeenCalledWith('account-a', 'plan-only'))
  bridge.listOpenAIModels.mockClear()
  remount()
  expect(await screen.findByRole('button', { name: /current model Plan model/ })).toBeVisible()
  expect(screen.queryByLabelText('Chat connection')).toBeNull()

  switchAccount('account-b')
  remount()
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Different account')
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Select model' }))
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  await user.click(await screen.findByRole('button', { name: 'Shared model' }))
  await waitFor(() => expect(save).toHaveBeenCalledWith('account-b', 'gpt-6.2-astra'))
  remount()
  expect(await screen.findByRole('button', { name: /current model Shared model/ })).toBeVisible()
  switchAccount('account-a')
  remount()
  expect(await screen.findByRole('button', { name: /current model Plan model/ })).toBeVisible()

  discover.mockResolvedValue({ models: [planCatalog.models[0]] })
  remount()
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Removed model{Enter}')
  expect(screen.getByRole('button', { name: 'Select model' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('a draft stays bound to its ChatGPT account across workspace changes without falling back to the API', async () => {
  const { switchAccount, discover } = setupChatGPT()
  const { user, bridge, menu } = await openPicker('Keep this question')
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  await user.click(await menu.findByRole('button', { name: 'Plan model' }))
  bridge.listOpenAIModels.mockClear()
  await user.click(screen.getByRole('button', { name: 'My desk' }))
  switchAccount('account-b')
  await user.click(screen.getByRole('button', { name: 'Ask Redstein' }))
  expect(await screen.findByText(/another ChatGPT account/)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Keep this question')

  await user.click(screen.getByRole('button', { name: 'My desk' }))
  switchAccount('account-a')
  let finish!: () => void
  discover.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(planCatalog) }))
  await user.click(screen.getByRole('button', { name: 'Ask Redstein' }))
  await waitFor(() => expect(finish).toBeDefined())
  expect(screen.queryByText(/Checking ChatGPT model/)).toBeNull()
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  await act(async () => finish())
  expect(await screen.findByRole('button', { name: /current model Plan model/ })).toBeVisible()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('a failed ChatGPT preference write leaves the draft blocked until the user makes a choice', async () => {
  const { save } = setupChatGPT()
  save.mockRejectedValueOnce(new Error('private error'))
  const { user, bridge, menu } = await openPicker('Unsent')
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  await user.click(await menu.findByRole('button', { name: 'Plan model' }))
  expect(await screen.findByText(/Could not save your ChatGPT model/)).toBeVisible()
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Unsent')
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('a saved API chat keeps its last model while another draft uses ChatGPT with the same slug', async () => {
  const { save } = setupChatGPT()
  const { user, chats, requests, bridge, menu, remount } = await openPicker()
  chats.set('legacy', {
    id: 'legacy', title: 'API conversation', exchanges: [
      { id: 'old', question: 'First', reply: 'One', model: 'gpt-6-luna' },
      { id: 'recent', question: 'Second', reply: 'Two', model: 'gpt-6.2-astra' },
    ],
  })
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  await user.click(await menu.findByRole('button', { name: 'Shared model' }))
  await waitFor(() => expect(save).toHaveBeenCalledWith('account-a', 'gpt-6.2-astra'))
  remount()
  await screen.findByRole('button', { name: /current model Shared model/ })
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Plan draft')
  await user.click(await screen.findByRole('button', { name: 'API conversation' }))
  await user.click(await screen.findByRole('button', { name: /current model GPT-6.2 Astra/ }))
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  expect(await screen.findByRole('button', { name: 'Shared model' })).toBeEnabled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: /current model GPT-6.2 Astra/ }))
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Follow up{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0]).toMatchObject({ chatId: 'legacy', model: 'gpt-6.2-astra', question: 'Follow up' })
  await user.click(screen.getByRole('button', { name: 'Draft · Plan draft' }))
  expect(await screen.findByRole('button', { name: /current model Shared model/ })).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Plan draft')
  expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
  expect(requests).toHaveLength(1)
})

async function openApiConversation(withAttachment = false) {
  const plan = setupChatGPT()
  const desktop = setupDesktop()
  desktop.chats.set('saved', {
    id: 'saved', title: 'API conversation', connection: 'openai-api', mode: 'chat',
    exchanges: [{
      id: 'first', question: 'Hello', reply: 'Hi', model: 'gpt-6.2-astra', connection: 'openai-api',
      attachments: withAttachment ? [{ name: 'notes.txt', mime: 'text/plain', size: 23 }] : undefined,
    }],
  })
  const reopen = async () => {
    desktop.remount()
    await desktop.user.click(await screen.findByRole('button', { name: 'API conversation' }))
    return screen.findByRole('button', { name: /current model GPT-6.2 Astra/ })
  }
  return { ...desktop, ...plan, reopen, trigger: await reopen() }
}

test.each(['account change', 'disconnect'])('an unsent plan selection in an API chat allows explicit API recovery after %s', async reason => {
  const { user, bridge, trigger, account, switchAccount, requests } = await openApiConversation()
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Keep this draft')
  await user.click(trigger)
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  await user.click(await screen.findByRole('button', { name: 'Shared model' }))
  await user.click(screen.getByRole('button', { name: 'My desk' }))
  if (reason === 'disconnect') {
    account.mockResolvedValue(null)
    vi.mocked(window.chatGPTModelPreference.read).mockResolvedValue({ error: 'Disconnected' })
  } else switchAccount('account-b')
  await user.click(screen.getByRole('button', { name: 'Ask Redstein' }))
  const notice = reason === 'disconnect' ? /Check your ChatGPT sign-in/ : /This draft uses another ChatGPT account/
  expect(await screen.findByText(notice)).toBeVisible()
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: /current model Shared model/ }))
  await user.click(connections().getByRole('button', { name: 'API' }))
  await user.click(await screen.findByRole('button', { name: 'GPT-6.2 Astra' }))
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Keep this draft')
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(bridge.askRedstein).toHaveBeenCalledWith('Keep this draft', 'saved', requests[0].id, 'gpt-6.2-astra', requests[0].effort)
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

test('editing an API message with a saved file allows a different API model and keeps other connections out of the picker', async () => {
  const { user } = await openApiConversation(true)
  await user.click(screen.getByRole('button', { name: 'Edit message' }))
  expect(screen.getByText(/shares the original files/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: /current model GPT-6.2 Astra/ }))
  expect(screen.queryByRole('group', { name: 'AI providers' })).toBeNull()
  expect(screen.queryByRole('group', { name: 'ChatGPT connection' })).toBeNull()
  await user.click(screen.getByRole('button', { name: 'GPT-6.2 Sol' }))
  expect(screen.getByRole('button', { name: 'Send in new chat' })).toBeEnabled()
  await user.click(screen.getByRole('button', { name: 'Cancel edit' }))
  await user.click(screen.getByRole('button', { name: /current model GPT-6.2 Sol/ }))
  expect(connections().getByRole('button', { name: 'ChatGPT' })).toBeEnabled()
})

test('a saved API chat switches to ChatGPT and back on the same model without losing its history or account', async () => {
  const { user, bridge, chats, requests, planRequests, reopen, finish, save, switchAccount, trigger } = await openApiConversation()
  const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.click(trigger)
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  await user.click(await screen.findByRole('button', { name: 'Shared model' }))
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await user.type(composer(), 'Continue{Enter}')
  expect(bridge.askChatGPT).toHaveBeenCalledWith(planRequests[0].id, expect.objectContaining({
    chatId: 'saved', previousTurnId: 'first', accountKey: 'account-a', model: 'gpt-6.2-astra',
  }))
  expect(requests).toHaveLength(0)
  await act(async () => planRequests[0].resolve({ reply: 'Plan answer' }))
  await waitFor(() => expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'false'))
  await user.type(composer(), 'Back to API')
  await user.click(await screen.findByRole('button', { name: /current model Shared model/ }))
  await user.click(connections().getByRole('button', { name: 'API' }))
  expect(screen.getByText(/API charges may apply/)).toBeVisible()
  await user.click(await screen.findByRole('button', { name: 'GPT-6.2 Astra' }))
  expect(screen.getByRole('button', { name: /current model GPT-6.2 Astra/ })).toHaveTextContent('API · GPT-6.2 Astra')
  expect(composer()).toHaveValue('Back to API')
  expect(requests).toHaveLength(0)
  await user.click(screen.getByRole('button', { name: 'Send message' }))
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(bridge.desktopChats.save).toHaveBeenLastCalledWith(
    'saved', requests[0].id, 'Back to API', '', 'gpt-6.2-astra', undefined, undefined,
    expect.objectContaining({ connection: 'openai-api', previousTurnId: planRequests[0].id, accountKey: 'account-a' }),
  )
  expect(bridge.askRedstein).toHaveBeenCalledWith('Back to API', 'saved', requests[0].id, 'gpt-6.2-astra', requests[0].effort, 'account-a')
  await act(async () => finish(0, 'API answer'))
  await waitFor(() => expect(screen.getByRole('log')).toHaveAttribute('aria-busy', 'false'))
  expect(chats.get('saved')?.exchanges.map(turn => turn.connection)).toEqual(['openai-api', 'chatgpt', 'openai-api'])
  expect(save).not.toHaveBeenCalled()
  switchAccount('account-b')
  await user.click(await reopen())
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  expect(await screen.findByText(/another ChatGPT account/)).toBeVisible()
  expect(planRequests).toHaveLength(1)
})

test.each(['switching tabs', 'reopening the picker'])('ChatGPT shows cached models immediately after %s', async action => {
  const { account, discover } = setupChatGPT()
  const { user, trigger, picker, menu, bridge } = await openPicker('Keep this draft')
  bridge.listOpenAIModels.mockClear()
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  expect(await menu.findByRole('button', { name: 'Plan model' })).toBeVisible()
  await user.type(menu.getByRole('searchbox'), 'shared')
  expect(menu.queryByText('Plan model')).toBeNull()

  if (action === 'switching tabs') {
    await user.click(connections().getByRole('button', { name: 'API' }))
  } else {
    await user.click(trigger)
    fireEvent(picker, Object.assign(new Event('toggle'), { oldState: 'open', newState: 'closed' }))
    await user.click(trigger)
  }
  let revokeAccess!: () => void
  account.mockImplementationOnce(() => new Promise(resolve => {
    revokeAccess = () => resolve({ name: null, email: null, planAccess: false })
  }))
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  expect(menu.getByRole('searchbox')).toHaveValue('')
  expect(menu.getByRole('button', { name: 'Plan model' })).toBeDisabled()
  expect(menu.queryByRole('button', { name: /Loading/ })).toBeNull()
  expect(menu.queryByText(/Loading models/)).toBeNull()
  await act(async () => revokeAccess())
  expect(menu.getByText(/plan access not granted/)).toBeVisible()
  expect(menu.queryByText('Plan model')).toBeNull()
  expect(menu.queryByText('Shared model')).toBeNull()
  expect(discover).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Keep this draft')
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

function startWithoutPreference() {
  const desktop = setupDesktop()
  localStorage.removeItem('openai.chatModel')
  desktop.bridge.listOpenAIModels.mockClear().mockResolvedValue({ error: 'API key missing' })
  desktop.remount()
  return desktop
}

test('a fresh authorized chat sends with the first visible model and its default level without an API key', async () => {
  const { discover, save } = setupChatGPT()
  discover.mockResolvedValue({ models: [sharedPlanModel, planCatalog.models[1]] })
  const { user, bridge } = startWithoutPreference()
  expect(await screen.findByRole('button', { name: /current model Shared model/ })).toBeVisible()
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(screen.getByRole('button', { name: 'Intelligence level, High' })).toBeVisible()
  expect(localStorage.getItem('chat.connection')).toBeNull()
  expect(save).not.toHaveBeenCalled()
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Hello{Enter}')
  expect(bridge.askChatGPT).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    accountKey: 'account-a', model: sharedPlanModel.slug, effort: 'high', prompt: 'Hello',
  }))
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('automatic ChatGPT selection prefers the current account’s saved model and effort', async () => {
  const { discover, save } = setupChatGPT()
  discover.mockResolvedValue({ models: [planCatalog.models[1], sharedPlanModel] })
  await save('account-a', sharedPlanModel.slug, 'minimal')
  const { bridge } = startWithoutPreference()
  expect(await screen.findByRole('button', { name: 'Intelligence level, Minimal' })).toBeVisible()
  expect(screen.getByRole('button', { name: /current model Shared model/ })).toBeVisible()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

test('a legacy last-sent API model keeps the API connection across restart', async () => {
  const { discover } = setupChatGPT()
  const { remount } = setupDesktop()
  remount()
  expect(await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ })).toBeVisible()
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(discover).not.toHaveBeenCalled()
})

test('continuing a saved API chat does not change the automatic ChatGPT default', async () => {
  setupChatGPT()
  const { user, bridge, chats, remount, finish, requests } = startWithoutPreference()
  chats.set('legacy', {
    id: 'legacy', title: 'API conversation', connection: 'openai-api',
    exchanges: [{ id: 'old', question: 'First', reply: 'One', model: 'gpt-6.2-sol' }],
  })
  bridge.listOpenAIModels.mockResolvedValue({ models: ['gpt-6.2-sol'], reasoning_efforts: {} })
  remount()
  await screen.findByRole('button', { name: /current model Shared model/ })
  await user.click(await screen.findByRole('button', { name: 'API conversation' }))
  await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ })
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Next{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0]).toMatchObject({ chatId: 'legacy', model: 'gpt-6.2-sol' })
  await act(async () => finish(0, 'Two'))
  await screen.findByText('Two')
  await user.click(screen.getByRole('button', { name: 'New chat' }))
  expect(await screen.findByRole('button', { name: /current model Shared model/ })).toBeVisible()
  remount()
  expect(await screen.findByRole('button', { name: /current model Shared model/ })).toBeVisible()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
})

test.each([null, { name: null, email: null, planAccess: false }] as const)(
  'a fresh profile without plan access keeps the API picker available for %j', async saved => {
    const { account, discover } = setupChatGPT()
    account.mockResolvedValue(saved)
    const { bridge } = startWithoutPreference()
    await waitFor(() => expect(bridge.listOpenAIModels).toHaveBeenCalled())
    expect(screen.queryByLabelText('Chat connection')).toBeNull()
    expect(discover).not.toHaveBeenCalled()
    expect(bridge.askChatGPT).not.toHaveBeenCalled()
    expect(bridge.askRedstein).not.toHaveBeenCalled()
  },
)

test('a late automatic catalog cannot override a manual API choice, even after restart', async () => {
  const { discover } = setupChatGPT()
  let finish!: () => void
  discover.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(planCatalog) }))
  const { user, bridge, remount } = startWithoutPreference()
  await waitFor(() => expect(discover).toHaveBeenCalled())
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Draft{Enter}')
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  bridge.listOpenAIModels.mockResolvedValue({ models: ['gpt-6.2-sol'], reasoning_efforts: {} })
  await user.click(screen.getByRole('button', { name: 'Select model' }))
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  await user.click(connections().getByRole('button', { name: 'API' }))
  await user.click(await menu.findByRole('button', { name: 'GPT-6.2 Sol' }))
  await act(async () => finish())
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Draft')
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(localStorage.getItem('chat.connection')).toBe('openai-api')
  discover.mockClear()
  remount()
  await user.click(await screen.findByRole('button', { name: 'Select model' }))
  expect(connections().getByRole('button', { name: 'API', pressed: true })).toBeVisible()
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(discover).not.toHaveBeenCalled()
})

test.each<[string, Awaited<ReturnType<Window['listChatGPTModels']>>, string | null]>([
  ['missing saved model', planCatalog, 'removed'],
  ['empty catalog', { models: [] }, null],
  ['catalog error', { error: 'private details' }, null],
])('automatic selection blocks sending on %s without falling back to API', async (_, catalog, saved) => {
  const { discover, save } = setupChatGPT()
  if (saved) await save('account-a', saved)
  discover.mockResolvedValue(catalog)
  const { user, bridge } = startWithoutPreference()
  await screen.findByRole('button', { name: /Refresh models|Retry/ })
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Draft{Enter}')
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(screen.queryByText(/private details/)).toBeNull()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('ChatGPT loads, refreshes and retries without an API key', async () => {
  const { discover } = setupChatGPT()
  localStorage.setItem('chat.connection', 'openai-api')
  const { user, bridge } = startWithoutPreference()
  await user.click(await screen.findByRole('button', { name: 'Select model' }))
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(await menu.findByText('API key missing')).toBeVisible()
  bridge.listOpenAIModels.mockClear()
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  expect(await menu.findByRole('button', { name: 'Plan model' })).toBeEnabled()
  expect(menu.queryByText('API key missing')).toBeNull()
  discover.mockRejectedValueOnce(new Error('private details')).mockResolvedValueOnce({ models: [] })
  await user.click(menu.getByRole('button', { name: 'Refresh' }))
  expect(discover).toHaveBeenLastCalledWith(true)
  expect(await menu.findByText(/Could not load ChatGPT models/)).toBeVisible()
  expect(menu.queryByText(/private details/)).toBeNull()
  await user.click(menu.getByRole('button', { name: 'Retry' }))
  expect(await menu.findByText(/No .*models available/i)).toBeVisible()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test.each([
  [null, /Sign in to ChatGPT/],
  [{ status: 'expired' }, /Sign in again/],
  [{ name: null, email: null, planAccess: false }, /plan access not granted/],
] as const)('ChatGPT explains unavailable access for %j without fetching either catalog', async (saved, hint) => {
  const { account, discover } = setupChatGPT()
  account.mockResolvedValue(saved)
  const { user, bridge, menu } = await openPicker()
  bridge.listOpenAIModels.mockClear()
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  expect(await menu.findByText(hint)).toBeVisible()
  expect(discover).not.toHaveBeenCalled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
})

test('closing resets the picker and a late catalog cannot overwrite the next account’s list', async () => {
  const { discover } = setupChatGPT()
  let finish!: () => void
  discover.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(planCatalog) }))
    .mockResolvedValueOnce({ models: [{ slug: 'new', displayName: 'Current model' }] })
  const { user, menu, trigger, picker } = await openPicker()
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  expect(menu.getByRole('button', { name: /Loading/ })).toBeDisabled()
  await user.click(trigger)
  fireEvent(picker, Object.assign(new Event('toggle'), { oldState: 'open', newState: 'closed' }))
  await user.click(trigger)
  expect(connections().getByRole('button', { name: 'API', pressed: true })).toBeVisible()
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  expect(await menu.findByRole('button', { name: 'Current model' })).toBeEnabled()
  await act(async () => finish())
  expect(menu.getByRole('button', { name: 'Current model' })).toBeVisible()
  expect(menu.queryByText('Plan model')).toBeNull()
})

test('Ask Redstein shows only supported providers', async () => {
  const { menu } = await openPicker()
  const providers = within(menu.getByRole('group', { name: 'AI providers' }))
  expect(providers.getAllByRole('button').map(button => button.getAttribute('aria-label')))
    .toEqual(['ChatGPT', 'Local', 'Uncensored'])
})

test('Local retries a library error without changing the current model or draft', async () => {
  const runtimeStatus = vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValue({ phase: 'ready', id: 'local' })
  vi.stubGlobal('localModelLibrary', {
    runtimeStatus,
    list: async () => ({ models: [{ id: 'local', name: 'Home', category: 'standard', status: 'available' }] }),
  })
  const { user, trigger, menu, bridge } = await openPicker('Keep this')
  await user.click(menu.getByRole('button', { name: 'Local' }))
  await menu.findByText(/Could not check the llama.cpp model/)
  await user.click(menu.getByRole('button', { name: 'Retry' }))
  await menu.findByRole('button', { name: 'Home' })
  expect(trigger).toHaveAccessibleName('Select model, current model GPT-6.2 Sol')
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Keep this')
  expect(bridge.askLlama).not.toHaveBeenCalled()
})

test('Enter on an unmatched search keeps the draft and the picker reopens on the real model', async () => {
  const { user, trigger, picker, menu, requests } = await openPicker('Keep this')
  const draft = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(menu.getByRole('searchbox'), 'sonnet{Enter}')
  expect(menu.getByText('No matching models')).toBeVisible()
  expect(trigger).toHaveAccessibleName('Select model, current model GPT-6.2 Sol')
  expect(draft).toHaveValue('Keep this')
  expect(requests).toHaveLength(0)

  await user.click(trigger)
  fireEvent(picker, Object.assign(new Event('toggle'), { oldState: 'open', newState: 'closed' }))
  await user.click(trigger)
  expect(within(menu.getByRole('group', { name: 'AI providers' })).getByRole('button', { name: 'ChatGPT', pressed: true })).toBeVisible()
  expect(menu.getByRole('button', { name: 'GPT-6.2 Sol', pressed: true })).toBeVisible()
})
