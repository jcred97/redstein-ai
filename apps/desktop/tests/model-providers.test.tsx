import { act, fireEvent, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const planCatalog = { models: [
  { slug: 'gpt-6.2-astra', displayName: 'Shared model' },
  { slug: 'plan-only', displayName: 'Plan model' },
] }

function setupChatGPT() {
  const account = vi.fn<Window['chatGPTSignIn']['account']>().mockResolvedValue({
    name: null, email: null, planAccess: true,
  })
  const discover = vi.fn<Window['listChatGPTModels']>().mockResolvedValue(planCatalog)
  vi.stubGlobal('chatGPTSignIn', { account })
  vi.stubGlobal('listChatGPTModels', discover)
  return { account, discover }
}

async function openPicker(message = '') {
  const desktop = setupDesktop()
  if (message) await desktop.user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), message)
  const trigger = await screen.findByRole('button', { name: 'Select model, current model GPT-6.2 Sol' })
  await desktop.user.click(trigger)
  const picker = screen.getByRole('group', { name: 'Select model' })
  return { ...desktop, trigger, picker, menu: within(picker) }
}

test('ChatGPT search and Enter leave the API model, effort and draft unchanged even for a shared slug', async () => {
  const { discover } = setupChatGPT()
  localStorage.setItem('openai.reasoningEffort.gpt-6.2-sol', 'high')
  const { user, trigger, bridge, menu } = await openPicker('Keep this draft')
  bridge.listOpenAIModels.mockClear()
  expect(discover).not.toHaveBeenCalled()
  const api = menu.getByRole('button', { name: 'OpenAI API', pressed: true })
  const search = menu.getByRole('searchbox')
  await user.type(search, 'sol')
  await user.click(menu.getByRole('button', { name: 'ChatGPT' }))
  expect(search).toHaveValue('')
  expect(menu.getByRole('button', { name: 'ChatGPT', pressed: true })).toBeVisible()
  expect(await menu.findByRole('button', { name: 'Plan model' })).toBeDisabled()
  await user.type(search, 'SHARED')
  expect(menu.queryByRole('button', { name: 'Plan model' })).toBeNull()
  await user.clear(search)
  await user.type(search, 'astra{Enter}')
  const shared = menu.getByRole('button', { name: 'Shared model' })
  expect(shared).toBeDisabled()
  await user.click(shared)
  await user.click(api)
  expect(search).toHaveValue('')
  expect(menu.getByRole('button', { name: 'GPT-6.2 Sol', pressed: true })).toBeEnabled()
  expect(trigger).toHaveAccessibleName('Select model, current model GPT-6.2 Sol')
  expect(screen.getByRole('button', { name: 'Intelligence level, High' })).toBeVisible()
  expect(screen.getByRole('textbox', { name: 'Message Redstein' })).toHaveValue('Keep this draft')
  expect(localStorage.getItem('openai.chatModel')).toBe('gpt-6.2-sol')
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test.each(['switching tabs', 'reopening the picker'])('ChatGPT shows cached models immediately after %s', async action => {
  const { account, discover } = setupChatGPT()
  const { user, trigger, picker, menu, bridge } = await openPicker('Keep this draft')
  bridge.listOpenAIModels.mockClear()
  await user.click(menu.getByRole('button', { name: 'ChatGPT' }))
  expect(await menu.findByRole('button', { name: 'Plan model' })).toBeVisible()
  await user.type(menu.getByRole('searchbox'), 'shared')
  expect(menu.queryByText('Plan model')).toBeNull()

  if (action === 'switching tabs') {
    await user.click(menu.getByRole('button', { name: 'OpenAI API' }))
  } else {
    await user.click(trigger)
    fireEvent(picker, Object.assign(new Event('toggle'), { oldState: 'open', newState: 'closed' }))
    await user.click(trigger)
  }
  let revokeAccess!: () => void
  account.mockImplementationOnce(() => new Promise(resolve => {
    revokeAccess = () => resolve({ name: null, email: null, planAccess: false })
  }))
  await user.click(menu.getByRole('button', { name: 'ChatGPT' }))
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

test('ChatGPT loads, refreshes and retries without an API key', async () => {
  const { discover } = setupChatGPT()
  const { user, bridge, remount } = setupDesktop()
  bridge.listOpenAIModels.mockResolvedValue({ error: 'API key missing' })
  localStorage.removeItem('openai.chatModel')
  remount()
  await user.click(await screen.findByRole('button', { name: 'Select model' }))
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  expect(await menu.findByText('API key missing')).toBeVisible()
  bridge.listOpenAIModels.mockClear()
  await user.click(menu.getByRole('button', { name: 'ChatGPT' }))
  expect(await menu.findByRole('button', { name: 'Plan model' })).toBeDisabled()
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
  await user.click(menu.getByRole('button', { name: 'ChatGPT' }))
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
  await user.click(menu.getByRole('button', { name: 'ChatGPT' }))
  expect(menu.getByRole('button', { name: /Loading/ })).toBeDisabled()
  await user.click(trigger)
  fireEvent(picker, Object.assign(new Event('toggle'), { oldState: 'open', newState: 'closed' }))
  await user.click(trigger)
  expect(menu.getByRole('button', { name: 'OpenAI API', pressed: true })).toBeVisible()
  await user.click(menu.getByRole('button', { name: 'ChatGPT' }))
  expect(await menu.findByRole('button', { name: 'Current model' })).toBeDisabled()
  await act(async () => finish())
  expect(menu.getByRole('button', { name: 'Current model' })).toBeVisible()
  expect(menu.queryByText('Plan model')).toBeNull()
})

test('switching provider previews replaces the list and clears search without fetching models', async () => {
  const { user, bridge, menu } = await openPicker()
  const openAI = menu.getByRole('button', { name: 'OpenAI', pressed: true })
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
  expect(menu.getByRole('button', { name: 'OpenAI', pressed: true })).toBeVisible()
  expect(menu.getByRole('button', { name: 'GPT-6.2 Sol', pressed: true })).toBeVisible()
})
