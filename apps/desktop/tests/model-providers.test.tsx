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
  expect(screen.getByRole('button', { name: 'Attach files' })).toBeDisabled()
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

test('Ask keeps Normal available and disables faster speeds when the model reports none', async () => {
  const { user, bridge } = setupDesktop()
  await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ })
  await user.click(screen.getByRole('button', { name: 'Speed, Normal' }))
  const menu = within(screen.getByRole('group', { name: 'Speed' }))
  expect(menu.getByRole('button', { name: 'Normal', pressed: true })).toBeEnabled()
  expect(menu.getByRole('button', { name: 'Fast' })).toBeDisabled()
  expect(menu.getByRole('button', { name: 'Ultrafast' })).toBeDisabled()
  await user.click(menu.getByRole('button', { name: 'Fast' }))
  expect(menu.getByRole('button', { name: 'Normal', pressed: true })).toBeVisible()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('Ask enables only advertised ChatGPT speeds and sends speed separately from intelligence', async () => {
  const { discover } = setupChatGPT()
  discover.mockResolvedValue({ models: [{ ...sharedPlanModel, speeds: ['fast'] }] })
  const { user, bridge, menu } = await openPicker('Keep my level')
  expect(screen.getByRole('button', { name: 'Speed, Normal' })).toBeVisible()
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
  expect(await screen.findByLabelText('Reply statistics')).toHaveTextContent(
    /tokens\/s · 35 output tokens .* to first token .* total · Ultrafast requested · Standard used/,
  )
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

test('switching provider previews replaces the list and clears search without fetching models', async () => {
  const { user, bridge, menu } = await openPicker()
  const openAI = within(menu.getByRole('group', { name: 'AI providers' })).getByRole('button', { name: 'ChatGPT', pressed: true })
  const anthropic = menu.getByRole('button', { name: 'Anthropic (preview)' })
  const google = menu.getByRole('button', { name: 'Google (preview)' })
  const search = menu.getByRole('searchbox', { name: 'Search models' })
  bridge.listOpenAIModels.mockClear()

  await user.click(anthropic)
  expect(openAI).toHaveAttribute('aria-pressed', 'false')
  expect(anthropic).toHaveAttribute('aria-pressed', 'true')
  expect(menu.queryByRole('button', { name: /^GPT-/ })).toBeNull()
  expect(menu.getByRole('button', { name: /Claude Sonnet/ })).toBeDisabled()
  await user.type(search, 'missing')
  expect(menu.queryByRole('button', { name: /Claude Sonnet/ })).toBeNull()

  await user.click(google)
  expect(google).toHaveAttribute('aria-pressed', 'true')
  expect(anthropic).toHaveAttribute('aria-pressed', 'false')
  expect(search).toHaveValue('')
  expect(menu.getByRole('button', { name: /Gemini Flash/ })).toBeDisabled()
  await user.click(openAI)
  expect(menu.getByRole('button', { name: 'GPT-6.2 Sol', pressed: true })).toBeEnabled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
})

test('Local and Uncensored share one installed catalog per opening and keep the active model and draft', async () => {
  const { discover, save } = setupChatGPT()
  const standard = 'qwen3:8b'
  const embedding = 'nomic-embed-text:latest'
  const uncensored = 'example/qwen3-abliterated:8b'
  const variant = 'hf.co/HauhauCS/Qwen3.6-35B-A3B-Uncensored-HauhauCS-Aggressive:Q4_K_M'
  const variantLabel = 'Qwen 3.6 35B A3B Uncensored'
  const list = vi.fn<Window['listOllamaModels']>().mockResolvedValueOnce({ models: [
    { name: standard, size: 5_200_000_000, category: 'standard' },
    { name: embedding, size: 274_000_000, category: 'standard' },
    { name: uncensored, size: 5_100_000_000, category: 'uncensored' },
    { name: variant, size: 22_000_000_000, category: 'uncensored', parameterSize: '35B', quantization: 'Q4_K_M' },
  ] }).mockResolvedValueOnce({ models: [] })
  vi.stubGlobal('listOllamaModels', list)
  const { user, trigger, picker, menu, bridge } = await openPicker('Keep this draft')
  const providers = within(menu.getByRole('group', { name: 'AI providers' }))
  const search = menu.getByRole('searchbox', { name: 'Search models' })
  bridge.listOpenAIModels.mockClear()
  expect(list).not.toHaveBeenCalled()

  await user.click(providers.getByRole('button', { name: 'Local' }))
  expect(await menu.findByRole('button', { name: 'Qwen 3' })).toHaveAttribute('title', standard)
  const embed = menu.getByRole('button', { name: 'Nomic Embed Text' })
  expect(embed).toBeDisabled()
  expect(embed).toHaveAttribute('title', embedding)
  expect(menu.queryByRole('button', { name: 'Qwen 3 Abliterated' })).toBeNull()
  await user.type(search, 'embed{Enter}')
  expect(embed).toBeDisabled()
  await user.clear(search)
  await user.type(search, 'qwen3:8b')
  expect(menu.getByRole('button', { name: 'Qwen 3' })).toBeEnabled()
  expect(menu.queryByRole('button', { name: 'Nomic Embed Text' })).toBeNull()
  expect(trigger).toHaveAccessibleName('Select model, current model GPT-6.2 Sol')

  await user.click(providers.getByRole('button', { name: 'Uncensored' }))
  expect(search).toHaveValue('')
  expect(menu.queryByRole('button', { name: 'Qwen 3' })).toBeNull()
  expect(menu.queryByRole('button', { name: 'Nomic Embed Text' })).toBeNull()
  fireEvent.change(search, { target: { value: variant } })
  const row = menu.getByRole('button', { name: variantLabel })
  expect(row).toBeEnabled()
  expect(row).toHaveAttribute('title', variant)
  expect(within(row).getByText('Aggressive · Q4_K_M')).toBeVisible()
  expect(menu.queryByRole('button', { name: 'Qwen 3 Abliterated' })).toBeNull()
  await user.clear(search)
  await user.type(search, 'example/qwen3')
  const abliterated = menu.getByRole('button', { name: 'Qwen 3 Abliterated' })
  expect(abliterated).toBeEnabled()
  expect(abliterated).toHaveAttribute('title', uncensored)
  expect(menu.queryByRole('button', { name: variantLabel })).toBeNull()
  expect(list).toHaveBeenCalledTimes(1)
  expect(trigger).toHaveAccessibleName('Select model, current model GPT-6.2 Sol')
  await user.click(trigger)
  fireEvent(picker, Object.assign(new Event('toggle'), { oldState: 'open', newState: 'closed' }))
  await user.click(trigger)
  expect(connections().getByRole('button', { name: 'API', pressed: true })).toBeVisible()
  expect(menu.getByRole('button', { name: 'GPT-6.2 Sol', pressed: true })).toBeEnabled()
  await user.click(providers.getByRole('button', { name: 'Uncensored' }))
  expect(await menu.findByText('No uncensored models installed.')).toBeVisible()
  expect(list).toHaveBeenCalledTimes(2)
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Keep this draft')
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(discover).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
})

test.each([
  ['Local', 'ollama', 'qwen3:8b', 'Qwen 3'],
  ['Uncensored', 'ollama-uncensored', 'example/qwen3-abliterated:8b', 'Qwen 3 Abliterated'],
] as const)('%s selection preserves the draft and restores the exact local tag without a cloud fallback', async (tab, connection, tag, label) => {
  const { discover, save } = setupChatGPT()
  const list = vi.fn<Window['listOllamaModels']>().mockResolvedValueOnce({ models: [
    { name: tag, size: 5_200_000_000, category: tab === 'Local' ? 'standard' : 'uncensored' },
  ] }).mockResolvedValue({ error: 'Ollama unavailable.' })
  vi.stubGlobal('listOllamaModels', list)
  const { user, trigger, menu, bridge, remount } = await openPicker('Keep this draft')
  bridge.listOpenAIModels.mockClear()
  await user.click(menu.getByRole('button', { name: tab }))
  await menu.findByRole('button', { name: label })
  await user.type(menu.getByRole('searchbox'), tag + '{Enter}')
  expect(trigger).toHaveAccessibleName(`Select model, current model ${label}`)
  expect(trigger).toHaveAttribute('title', tag)
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Keep this draft')
  expect(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
  expect(screen.getByRole('button', { name: 'Attach files' })).toBeDisabled()
  expect(screen.queryByRole('button', { name: /Intelligence level/ })).toBeNull()
  expect(localStorage.getItem('chat.connection')).toBe(connection)
  expect(localStorage.getItem('openai.chatModel')).toBe('gpt-6.2-sol')
  remount()
  const restored = await screen.findByRole('button', { name: `Select model, current model ${label}` })
  await user.click(restored)
  expect(await screen.findByText('Ollama unavailable.')).toBeVisible()
  expect(screen.getByRole('button', { name: tab, pressed: true })).toBeVisible()
  expect(restored).toHaveAttribute('title', tag)
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(discover).not.toHaveBeenCalled()
  expect(save).not.toHaveBeenCalled()
})

async function openSavedLocalChat(localOnly = false, accountKey?: string) {
  const plan = setupChatGPT()
  vi.stubGlobal('listOllamaModels', async () => ({ models: [
    { name: 'qwen3:8b', size: 5_200_000_000, category: 'standard' },
    { name: 'llama3.1:8b', size: 4_900_000_000, category: 'standard' },
    { name: 'example/qwen3-abliterated:8b', size: 5_100_000_000, category: 'uncensored' },
  ] }))
  const { chats, remount, bridge, user } = setupDesktop()
  chats.set('saved', {
    id: 'saved', title: 'Offline chat', provider: 'ollama', connection: 'ollama', mode: 'chat', localOnly, accountKey,
    exchanges: [{ id: 'initial', question: 'First', reply: 'One', model: 'qwen3:8b' }],
  })
  remount()
  await screen.findByRole('button', { name: /current model GPT-6.2 Sol/ })
  bridge.listOpenAIModels.mockClear()
  await user.click(await screen.findByRole('button', { name: 'Offline chat' }))
  await user.click(await screen.findByRole('button', { name: /current model Qwen 3/ }))
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(await menu.findByRole('button', { name: 'Qwen 3', pressed: true })).toBeEnabled()
  return { ...plan, user, menu, bridge }
}

test('a saved Local chat can select Uncensored and switch back to the API before sending', async () => {
  const { user, menu, bridge } = await openSavedLocalChat()
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  expect(menu.getByRole('button', { name: 'Qwen 3 Abliterated' })).toBeEnabled()
  await user.type(menu.getByRole('searchbox'), 'qwen3{Enter}')
  expect(screen.getByText(/Sending with an Uncensored or Abliterated model/)).toBeVisible()
  await user.click(screen.getByRole('button', { name: /current model Qwen 3 Abliterated/ }))
  await user.click(within(menu.getByRole('group', { name: 'AI providers' })).getByRole('button', { name: 'ChatGPT' }))
  await user.click(await menu.findByRole('button', { name: 'GPT-6.2 Sol' }))
  expect(screen.queryByText(/Sending with an Uncensored or Abliterated model/)).toBeNull()
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  expect(localStorage.getItem('chat.connection')).toBeNull()
  expect(bridge.askOllama).not.toHaveBeenCalled()
})

test('a saved Local chat can use ChatGPT without writing new-chat preferences', async () => {
  const { user, menu, save, bridge } = await openSavedLocalChat()
  await user.click(within(menu.getByRole('group', { name: 'AI providers' })).getByRole('button', { name: 'ChatGPT' }))
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  await user.click(await menu.findByRole('button', { name: 'Plan model' }))
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  await user.click(screen.getByRole('button', { name: /current model Plan model/ }))
  await user.click(connections().getByRole('button', { name: 'API' }))
  await user.click(await menu.findByRole('button', { name: 'GPT-6.2 Sol' }))
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
  await user.click(screen.getByRole('button', { name: /current model GPT-6.2 Sol/ }))
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  await waitFor(() => expect(menu.getByRole('button', { name: 'Plan model' })).toBeEnabled())
  expect(save).not.toHaveBeenCalled()
  expect(bridge.desktopChats.bindChatGPT).not.toHaveBeenCalled()
  expect(localStorage.getItem('chat.connection')).toBeNull()
})

test.each(['chatgpt', 'openai-api'] as const)('selecting Uncensored in a saved %s chat preserves its cloud binding until send', async connection => {
  const { save } = setupChatGPT()
  vi.stubGlobal('listOllamaModels', async () => ({ models: [
    { name: 'qwen3-abliterated:8b', size: 5_100_000_000, category: 'uncensored' },
  ] }))
  const { user, chats, remount, bridge } = setupDesktop()
  const plan = connection === 'chatgpt'
  chats.set('cloud', {
    id: 'cloud', title: 'Cloud chat', provider: 'openai', connection, mode: 'chat',
    accountKey: plan ? 'account-a' : null,
    exchanges: [{ id: 'first', question: 'Hello', reply: 'Hi', model: plan ? 'plan-only' : 'gpt-6.2-astra' }],
  })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Cloud chat' }))
  const original = plan ? 'Plan model' : 'GPT-6.2 Astra'
  await user.click(await screen.findByRole('button', { name: `Select model, current model ${original}` }))
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  await user.click(await menu.findByRole('button', { name: 'Qwen 3 Abliterated' }))
  expect(screen.getByText(/permanently limit this chat/)).toBeVisible()
  expect(bridge.desktopChats.lockLocal).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: /current model Qwen 3 Abliterated/ }))
  await user.click(within(menu.getByRole('group', { name: 'AI providers' })).getByRole('button', { name: 'ChatGPT' }))
  await user.click(connections().getByRole('button', { name: plan ? 'API' : 'ChatGPT' }))
  expect(await menu.findByRole('button', { name: plan ? 'GPT-6.2 Astra' : 'Plan model' })).toBeEnabled()
  await user.click(connections().getByRole('button', { name: plan ? 'ChatGPT' : 'API' }))
  await waitFor(() => expect(menu.getByRole('button', { name: original })).toBeEnabled())
  await user.click(menu.getByRole('button', { name: original }))
  expect(screen.queryByText(/permanently limit this chat/)).toBeNull()
  expect(save).not.toHaveBeenCalled()
  expect(localStorage.getItem('chat.connection')).toBeNull()
})

test('a saved Local chat with a prior ChatGPT account cannot switch to another account', async () => {
  const { user, menu, discover } = await openSavedLocalChat(false, 'account-b')
  await user.click(within(menu.getByRole('group', { name: 'AI providers' })).getByRole('button', { name: 'ChatGPT' }))
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  expect(await menu.findByText(/This chat uses another ChatGPT account/)).toBeVisible()
  expect(discover).not.toHaveBeenCalled()
  expect(screen.getByRole('button', { name: /current model Qwen 3/ })).toHaveAttribute('title', 'qwen3:8b')
  expect(screen.queryByLabelText('Chat connection')).toBeNull()
})

test('a local-only chat keeps both local groups available and blocks both cloud catalogs', async () => {
  const { user, menu, discover, bridge } = await openSavedLocalChat(true)
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  expect(menu.getByRole('button', { name: 'Qwen 3 Abliterated' })).toBeEnabled()
  await user.click(within(menu.getByRole('group', { name: 'AI providers' })).getByRole('button', { name: 'ChatGPT' }))
  expect(menu.getByText(/This chat is local only/)).toBeVisible()
  expect(menu.getByRole('button', { name: 'Refresh' })).toBeDisabled()
  expect(menu.queryByRole('button', { name: 'GPT-6.2 Sol' })).toBeNull()
  await user.click(connections().getByRole('button', { name: 'ChatGPT' }))
  expect(menu.getByText(/This chat is local only/)).toBeVisible()
  expect(menu.getByRole('searchbox')).toBeDisabled()
  await user.click(menu.getByRole('button', { name: 'Local' }))
  await user.click(menu.getByRole('button', { name: 'Llama 3.1' }))
  expect(screen.getByRole('button', { name: /current model Llama 3.1/ })).toHaveAttribute('title', 'llama3.1:8b')
  expect(localStorage.getItem('chat.connection')).toBeNull()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(discover).not.toHaveBeenCalled()
})

test('Local retries a failed Ollama lookup and refreshes both categories on demand', async () => {
  const error = 'Could not reach Ollama. Start Ollama and try again.'
  const name = 'llama3.1:8b'
  const list = vi.fn<Window['listOllamaModels']>()
    .mockResolvedValueOnce({ error })
    .mockResolvedValueOnce({ models: [] })
    .mockResolvedValueOnce({ models: [{ name, size: 4_900_000_000, category: 'standard' }] })
  vi.stubGlobal('listOllamaModels', list)
  const { user, menu } = await openPicker()
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  expect(await menu.findByText(error)).toBeVisible()
  expect(list).toHaveBeenCalledTimes(1)
  await user.click(menu.getByRole('button', { name: 'Retry' }))
  expect(await menu.findByText('No uncensored models installed.')).toBeVisible()
  expect(menu.queryByText(error)).toBeNull()
  await user.click(menu.getByRole('button', { name: 'Local' }))
  expect(menu.getByText('No standard models installed.')).toBeVisible()
  expect(list).toHaveBeenCalledTimes(2)
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  await user.click(menu.getByRole('button', { name: 'Refresh' }))
  await user.click(menu.getByRole('button', { name: 'Local' }))
  const llama = await menu.findByRole('button', { name: 'Llama 3.1' })
  expect(llama).toBeEnabled()
  expect(llama).toHaveAttribute('title', name)
  expect(list).toHaveBeenCalledTimes(3)
})

test('Enter on a preview keeps the draft and the picker reopens on the real model', async () => {
  const { user, trigger, picker, menu, requests } = await openPicker('Keep this')
  const draft = screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.click(menu.getByRole('button', { name: 'Anthropic (preview)' }))
  await user.type(menu.getByRole('searchbox'), 'sonnet{Enter}')
  expect(menu.getByRole('button', { name: /Claude Sonnet/ })).toBeDisabled()
  expect(trigger).toHaveAccessibleName('Select model, current model GPT-6.2 Sol')
  expect(draft).toHaveValue('Keep this')
  expect(requests).toHaveLength(0)

  await user.click(trigger)
  fireEvent(picker, Object.assign(new Event('toggle'), { oldState: 'open', newState: 'closed' }))
  await user.click(trigger)
  expect(within(menu.getByRole('group', { name: 'AI providers' })).getByRole('button', { name: 'ChatGPT', pressed: true })).toBeVisible()
  expect(menu.getByRole('button', { name: 'GPT-6.2 Sol', pressed: true })).toBeVisible()
})
