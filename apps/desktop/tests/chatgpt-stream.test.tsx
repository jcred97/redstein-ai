import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
const model = () => screen.findByRole('button', { name: /current model Plan model/ })
const reply = () => screen.findByRole('article', { name: 'Redstein’s reply' })
const stop = () => screen.getByRole('button', { name: 'Stop response' })

async function openChatGPT() {
  localStorage.setItem('chat.connection', 'chatgpt')
  vi.stubGlobal('chatGPTModelPreference', {
    read: async () => ({ accountKey: 'account-a', model: 'gpt-6.2-sol', efforts: { 'gpt-6.2-sol': 'high' } }),
  })
  vi.stubGlobal('listChatGPTModels', async () => ({
    models: [{ slug: 'gpt-6.2-sol', displayName: 'Plan model', reasoningEfforts: ['medium', 'high'] }],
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
  expect(screen.getByText(/Completed replies are saved locally/)).toBeVisible()
  await user.type(composer(), 'My question{Enter}')
  expect(bridge.askChatGPT).toHaveBeenCalledWith(planRequests[0].id, {
    accountKey: 'account-a', model: 'gpt-6.2-sol', effort: 'high', prompt: 'My question',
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
  await screen.findByRole('button', { name: 'Start new chat' })
  act(() => emitPlan(0, 'stale'))
  expect(await reply()).toHaveTextContent(/^First answer$/)
  expect(screen.queryByRole('button', { name: /Edit message|Regenerate reply|Send message/ })).toBeNull()
  expect(await screen.findByText(/Saved locally/)).toBeVisible()
  expect(bridge.desktopChats.save).toHaveBeenCalledWith(
    expect.any(String), planRequests[0].id, 'My question', 'First answer', 'gpt-6.2-sol',
    undefined, undefined, { connection: 'chatgpt', effort: 'high' },
  )
  await user.click(screen.getByRole('button', { name: 'Start new chat' }))
  await model()
  expect(composer()).toHaveValue('')
  expect(planRequests).toHaveLength(1)
  expectIsolated(desktop, 1)
})

test('a ChatGPT save retry reuses the turn without resending or generating an API title', async () => {
  const desktop = await openChatGPT()
  const { user, planRequests, bridge } = desktop
  const save = bridge.desktopChats.save
  save.mockResolvedValueOnce({ error: 'Storage unavailable' })
    .mockResolvedValueOnce({ title: 'Save me', needs_title: true })
  await user.type(composer(), 'Save me{Enter}')
  await act(async () => planRequests[0].resolve({ reply: 'Answer' }))
  await screen.findByRole('button', { name: 'Start new chat' })
  const retry = await screen.findByRole('button', { name: 'Retry saving reply' })
  expect(await reply()).toHaveTextContent('Answer')
  expect(screen.getByRole('alert')).toHaveTextContent('Storage unavailable')
  expect(screen.queryByText(/Saved locally/)).toBeNull()
  await user.click(retry)
  expect(await screen.findByText(/Saved locally/)).toBeVisible()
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
  await screen.findByText(/Saved locally/)
  const [chat] = chats.values()
  expect(chat).toMatchObject({
    projectId: 'trip', connection: 'chatgpt',
    exchanges: [{ model: 'gpt-6.2-sol', effort: 'high', question: 'Plan trip', reply: 'Cebu' }],
  })
  const discover = vi.fn()
  vi.stubGlobal('listChatGPTModels', discover)
  vi.stubGlobal('chatGPTModelPreference', { read: async () => ({ error: 'Signed out' }) })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Travel' }))
  await user.click(await screen.findByRole('button', { name: 'Plan trip' }))
  expect(await reply()).toHaveTextContent('Cebu')
  expect(screen.getByLabelText('Chat connection')).toHaveTextContent('ChatGPT')
  expect(screen.getByText(/GPT-6.2 Sol/)).toBeVisible()
  expect(screen.queryByRole('button', { name: /Send message|Regenerate reply|Edit message/ })).toBeNull()
  expect(bridge.desktopChats.load).toHaveBeenCalledWith(chat.id)
  expect(discover).not.toHaveBeenCalled()
  expect(planRequests).toHaveLength(1)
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
  await screen.findByRole('button', { name: 'Start new chat' })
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
  await screen.findByRole('button', { name: 'Start new chat' })
  expect(desktop.bridge.stopRedstein.mock.calls).toEqual([[planRequests[1].id]])
  expect(screen.getByText('Stopped')).toBeVisible()
  expectIsolated(desktop)
  expect(await reply()).toHaveTextContent(/^Two$/)
  act(() => emitPlan(1, 'late'))
  await act(async () => planRequests[0].resolve({ reply: 'One' }))
  await user.click(await screen.findByRole('button', { name: 'First prompt' }))
  await screen.findByRole('button', { name: 'Start new chat' })
  expect(await reply()).toHaveTextContent(/^One$/)
  await act(async () => planRequests[1].resolve({ reply: 'Two buffered and late' }))
  await user.click(await screen.findByRole('button', { name: /Second prompt/ }))
  expect(await reply()).toHaveTextContent(/^Two$/)
  expect(screen.getByText('Stopped')).toBeVisible()
  remount()
  await model()
  expect(await screen.findByRole('button', { name: 'First prompt' })).toBeVisible()
  expect(screen.queryByText(/Second prompt/)).toBeNull()
  expectIsolated(desktop, 1)
})
