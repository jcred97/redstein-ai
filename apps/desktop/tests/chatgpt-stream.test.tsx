import { act, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
const model = () => screen.findByRole('button', { name: /current model Plan model/ })
const reply = () => screen.findByRole('article', { name: 'Redstein’s reply' })

async function openChatGPT() {
  localStorage.setItem('chat.connection', 'chatgpt')
  vi.stubGlobal('chatGPTModelPreference', {
    read: async () => ({ accountKey: 'account-a', model: 'plan', efforts: { plan: 'high' } }),
  })
  vi.stubGlobal('listChatGPTModels', async () => ({
    models: [{ slug: 'plan', displayName: 'Plan model', reasoningEfforts: ['medium', 'high'] }],
  }))
  const desktop = setupDesktop()
  await model()
  return desktop
}

function expectIsolated({ bridge }: ReturnType<typeof setupDesktop>) {
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  expect(bridge.desktopChats.generateTitle).not.toHaveBeenCalled()
  expect(bridge.desktopChats.branch).not.toHaveBeenCalled()
  expect(localStorage.getItem('openai.chatModel')).toBe('gpt-6.2-sol')
}

test('ChatGPT streams before completion and never checkpoints or persists its temporary turn', async () => {
  const desktop = await openChatGPT()
  const { user, planRequests, bridge, emitPlan } = desktop
  expect(screen.getByText(/Temporary chat · One message only/)).toBeVisible()
  await user.type(composer(), 'My question{Enter}')
  expect(bridge.askChatGPT).toHaveBeenCalledWith(planRequests[0].id, {
    accountKey: 'account-a', model: 'plan', effort: 'high', prompt: 'My question',
  })
  expect(screen.queryByRole('button', { name: 'Stop response' })).toBeNull()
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
  expect(screen.getByText(/temporary chat closes when you exit Redstein/i)).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Start new chat' }))
  await model()
  expect(composer()).toHaveValue('')
  expect(planRequests).toHaveLength(1)
  expectIsolated(desktop)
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
  expect(planRequests).toHaveLength(1)
  await user.type(composer(), '{Enter}')
  expect(planRequests[1].id).not.toBe(planRequests[0].id)
  act(() => { emitPlan(0, 'stale'); emitPlan(1, 'Fresh') })
  const next = await reply()
  await waitFor(() => expect(next).toHaveTextContent(/^Fresh$/))
  await act(async () => planRequests[1].resolve({ reply: 'Fresh' }))
  expectIsolated(desktop)
})

test('two temporary chats receive independent streams across navigation and disappear on restart', async () => {
  const desktop = await openChatGPT()
  const { user, planRequests, emitPlan, remount } = desktop
  await user.type(composer(), 'First prompt{Enter}')
  await user.click(screen.getByRole('button', { name: 'New chat' }))
  await model()
  await user.type(composer(), 'Second prompt{Enter}')
  act(() => { emitPlan(0, 'One'); emitPlan(1, 'Two') })
  const second = await reply()
  await waitFor(() => expect(second).toHaveTextContent(/^Two$/))
  await act(async () => planRequests[0].resolve({ reply: 'One' }))
  await user.click(await screen.findByRole('button', { name: /First prompt/ }))
  await screen.findByRole('button', { name: 'Start new chat' })
  expect(await reply()).toHaveTextContent(/^One$/)
  await act(async () => planRequests[1].resolve({ reply: 'Two' }))
  await user.click(await screen.findByRole('button', { name: /Second prompt/ }))
  expect(await reply()).toHaveTextContent(/^Two$/)
  remount()
  await model()
  expect(screen.queryByText(/First prompt|Second prompt/)).toBeNull()
  expectIsolated(desktop)
})
