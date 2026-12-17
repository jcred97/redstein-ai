import { act, render, screen, within } from '@testing-library/react'
import { expect, onTestFinished, test, vi } from 'vitest'
import { ChatGPTConnectionCard } from '../src/settings/providers/ChatGPTConnectionCard'
import { setupDesktop } from './desktop'

test('ChatGPT stays disconnected while the OpenAI API key is saved, replaced and disconnected', async () => {
  vi.stubGlobal('chatGPTSignIn', { account: async () => null })
  const settings = {
    status: async () => ({ suffix: null }),
    testAndSave: vi.fn(async (key: string) => ({ suffix: key.slice(-4) })),
    disconnect: vi.fn(async () => ({ suffix: null })),
  }
  vi.stubGlobal('openAISettings', settings)
  const { user } = setupDesktop()
  await user.click(screen.getByRole('button', { name: 'JR profile and settings' }))
  await user.click(screen.getByRole('button', { name: 'Settings' }))

  function expectDisconnected() {
    const chatGPT = within(screen.getByRole('region', { name: 'ChatGPT' }))
    expect(chatGPT.getByRole('status')).toHaveTextContent('Disconnected')
    expect(chatGPT.queryByText('ChatGPT plan access')).not.toBeInTheDocument()
    expect(chatGPT.getByRole('button', { name: 'Continue with ChatGPT' })).toBeEnabled()
  }

  const api = within(screen.getByRole('region', { name: 'OpenAI API' }))
  expectDisconnected()
  await user.selectOptions(await api.findByRole('combobox', { name: 'Provider' }), 'openai')
  await user.type(api.getByLabelText('API key'), 'test-1234')
  await user.click(api.getByRole('button', { name: 'Test & Save' }))
  expect(settings.testAndSave).toHaveBeenCalledWith('test-1234')
  expect(await api.findByText('••••1234')).toBeVisible()
  expectDisconnected()

  await user.click(api.getByRole('button', { name: 'Replace key' }))
  await user.type(api.getByLabelText('API key'), 'test-5678')
  await user.click(api.getByRole('button', { name: 'Test & Save' }))
  expect(settings.testAndSave).toHaveBeenLastCalledWith('test-5678')
  expect(await api.findByText('••••5678')).toBeVisible()
  expectDisconnected()

  await user.click(api.getByRole('button', { name: 'Disconnect' }))
  expect(settings.disconnect).toHaveBeenCalledTimes(1)
  expect(await api.findByRole('combobox', { name: 'Provider' })).toHaveValue('')
  expectDisconnected()
})

async function openSignIn(issue?: 'expired' | 'storage-error') {
  const settings = {
    status: async () => ({ suffix: '1234' }),
    testAndSave: vi.fn(),
    disconnect: vi.fn(),
  }
  const signIn = {
    account: vi.fn<Window['chatGPTSignIn']['account']>().mockResolvedValue(issue ? { status: issue } : null),
    start: vi.fn<Window['chatGPTSignIn']['start']>(),
    disconnect: vi.fn<Window['chatGPTSignIn']['disconnect']>(),
    cancel: vi.fn(async () => {}),
  }
  vi.stubGlobal('openAISettings', settings)
  vi.stubGlobal('chatGPTSignIn', signIn)
  const { user, bridge } = setupDesktop()
  await user.click(screen.getByRole('button', { name: 'JR profile and settings' }))
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  const api = within(screen.getByRole('region', { name: 'OpenAI API' }))
  expect(await api.findByText('••••1234')).toBeVisible()
  bridge.listOpenAIModels.mockClear()
  const chatGPT = within(screen.getByRole('region', { name: 'ChatGPT' }))
  const button = chatGPT.getByRole('button', { name: 'Continue with ChatGPT' })
  return { user, signIn, settings, chatGPT, api, button, bridge }
}

test('switching settings sections focuses the heading and discards an unsaved replacement key', async () => {
  const { user, api, settings } = await openSignIn()
  const navigation = within(screen.getByRole('navigation', { name: 'Settings sections' }))
  await user.click(api.getByRole('button', { name: 'Replace key' }))
  await user.type(api.getByLabelText('API key'), 'test-unsaved')

  for (const name of ['Profile', 'Appearance', 'AI providers']) {
    await user.click(navigation.getByRole('button', { name }))
    expect(navigation.getByRole('button', { current: 'page' })).toHaveAccessibleName(name)
    expect(screen.getByRole('heading', { level: 1, name })).toHaveFocus()
  }

  expect(await screen.findByText('••••1234')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Replace key' }))
  expect(screen.getByLabelText('API key')).toHaveValue('')
  expect(settings.testAndSave).not.toHaveBeenCalled()
})

test.each([
  { planAccess: true, label: 'Granted' },
  { planAccess: false, label: 'Not granted' },
])('a verified account shows plan access as $label without enabling chat or changing the API key', async ({ planAccess, label }) => {
  const { user, signIn, chatGPT, button, api, settings, bridge } = await openSignIn()
  const account = { name: 'Alex Smith', email: 'alex@example.com', planAccess }
  signIn.start.mockResolvedValueOnce({ status: 'signed-in', account })
  await user.click(button)
  expect(chatGPT.getByRole('status')).toHaveTextContent('Signed in')
  expect(chatGPT.getByText(account.name)).toBeVisible()
  expect(chatGPT.getByText(account.email)).toBeVisible()
  expect(chatGPT.getByText('ChatGPT plan access')).toBeVisible()
  expect(chatGPT.getByText(label)).toBeVisible()
  expect(chatGPT.getByText(/encrypted on this PC.*restored.*plan is unavailable/)).toBeVisible()
  expect(chatGPT.getByRole('button', { name: 'Disconnect ChatGPT' })).toHaveAccessibleDescription(/only your ChatGPT sign-in on this PC/)
  expect(api.getByText('••••1234')).toBeVisible()
  expect(settings.testAndSave).not.toHaveBeenCalled()
  expect(settings.disconnect).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Profile' }))
  signIn.account.mockResolvedValue({ ...account, name: null })
  await user.click(screen.getByRole('button', { name: 'AI providers' }))
  expect(await screen.findByText(account.email)).toBeVisible()
  expect(screen.getByText(label)).toBeVisible()
  expect(screen.queryByText(account.name)).not.toBeInTheDocument()
  expect(signIn.start).toHaveBeenCalledTimes(1)
  expect(signIn.cancel).not.toHaveBeenCalled()
})

const connected = { name: 'Alex', email: null, planAccess: true }

test('disconnecting ChatGPT ignores a late account check and leaves saved chats and the API key alone', async () => {
  const { user, signIn, chatGPT, button, api, settings, bridge } = await openSignIn()
  signIn.start.mockResolvedValueOnce({ status: 'signed-in', account: connected })
  await user.click(button)
  let finishCheck!: () => void
  signIn.account.mockImplementationOnce(() => new Promise(resolve => { finishCheck = () => resolve(connected) }))
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  let finishDisconnect!: () => void
  signIn.disconnect.mockImplementationOnce(() => new Promise(resolve => {
    finishDisconnect = () => resolve({ status: 'disconnected' })
  }))
  await user.click(chatGPT.getByRole('button', { name: 'Disconnect ChatGPT' }))
  expect(chatGPT.getByRole('button', { name: 'Disconnecting…' })).toBeDisabled()
  expect(chatGPT.getByText('Alex')).toBeVisible()
  await act(async () => finishDisconnect())
  await act(async () => finishCheck())
  expect(chatGPT.getByRole('status')).toHaveTextContent('Disconnected')
  expect(chatGPT.queryByText('Alex')).not.toBeInTheDocument()
  expect(chatGPT.getByText(/ChatGPT disconnected on this PC/)).toBeVisible()
  expect(chatGPT.getByRole('button', { name: 'Continue with ChatGPT' })).toBeEnabled()
  expect(signIn.disconnect).toHaveBeenCalledTimes(1)
  expect(api.getByText('••••1234')).toBeVisible()
  expect(settings.disconnect).not.toHaveBeenCalled()
  expect(settings.testAndSave).not.toHaveBeenCalled()
  expect(bridge.desktopChats.delete).not.toHaveBeenCalled()
})

test('failed disconnect preserves the account and allows retry without exposing private details', async () => {
  const { user, signIn, chatGPT, button } = await openSignIn()
  signIn.start.mockResolvedValueOnce({ status: 'signed-in', account: connected })
  await user.click(button)
  const disconnect = chatGPT.getByRole('button', { name: 'Disconnect ChatGPT' })
  signIn.disconnect.mockResolvedValueOnce({ status: 'storage-error' }).mockRejectedValueOnce(new Error('private details'))
  await user.click(disconnect)
  expect(chatGPT.getByText(/Could not disconnect/)).toBeVisible()
  await user.click(disconnect)
  expect(chatGPT.getByText(/Could not confirm disconnection/)).toBeVisible()
  expect(chatGPT.queryByText(/private details/)).not.toBeInTheDocument()
  expect(chatGPT.getByText('Alex')).toBeVisible()
  expect(disconnect).toBeEnabled()
})

async function renderConnectedCard() {
  vi.useFakeTimers()
  onTestFinished(() => { vi.useRealTimers() })
  const account = vi.fn<Window['chatGPTSignIn']['account']>().mockResolvedValue(connected)
  vi.stubGlobal('chatGPTSignIn', { account })
  const { unmount } = render(<ChatGPTConnectionCard />)
  await act(async () => { await vi.advanceTimersByTimeAsync(0) })
  expect(screen.getByText('Granted')).toBeVisible()
  account.mockClear()
  return { account, unmount }
}

test('open Settings updates plan access each minute and prompts on expiry when focused', async () => {
  const { account } = await renderConnectedCard()
  account.mockResolvedValueOnce({ ...connected, planAccess: false }).mockResolvedValueOnce({ status: 'expired' })
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
  expect(screen.getByText('Not granted')).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('Signed in')
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(screen.getByRole('button', { name: 'Continue with ChatGPT' })).toHaveAccessibleDescription(/session expired/)
  await act(async () => {
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(60_000)
  })
  expect(account).toHaveBeenCalledTimes(2)
})

test('a failed bridge check keeps the last account until the next successful check', async () => {
  const { account } = await renderConnectedCard()
  account.mockRejectedValueOnce(new Error('private details'))
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(screen.getByText('Alex')).toBeVisible()
  expect(screen.getByText(/will try again automatically/)).toBeVisible()
  expect(screen.queryByText(/private details/)).not.toBeInTheDocument()
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
  expect(screen.queryByText(/will try again automatically/)).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Signed in')
})

test('focus and timer checks do not overlap and stop when the card closes', async () => {
  const { account, unmount } = await renderConnectedCard()
  let finish!: () => void
  account.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(connected) }))
  await act(async () => {
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(60_000)
  })
  expect(account).toHaveBeenCalledTimes(1)
  await act(async () => finish())
  unmount()
  window.dispatchEvent(new Event('focus'))
  await vi.advanceTimersByTimeAsync(60_000)
  expect(account).toHaveBeenCalledTimes(1)
})

test.each([
  ['expired', /session expired/],
  ['storage-error', /could not read/],
] as const)('a saved session with %s prompts for sign-in before replacement', async (issue, reason) => {
  const { user, signIn, chatGPT, button } = await openSignIn(issue)
  expect(button).toHaveAccessibleDescription(reason)
  expect(chatGPT.getByRole('button', { name: 'Disconnect ChatGPT' })).toBeEnabled()
  expect(button).toHaveAccessibleDescription(/replace the saved session only after verifying/)
  expect(signIn.start).not.toHaveBeenCalled()
  signIn.start.mockResolvedValueOnce({ status: 'storage-error' })
  await user.click(button)
  expect(chatGPT.getByText(/could not save/)).toBeVisible()
  expect(button).toHaveAccessibleDescription(reason)
  const account = { name: 'Alex', email: null, planAccess: false }
  signIn.start.mockResolvedValueOnce({ status: 'signed-in', account })
  await user.click(button)
  expect(chatGPT.getByText('Alex')).toBeVisible()
  expect(chatGPT.queryByText(reason)).not.toBeInTheDocument()
})

test('ChatGPT can cancel and retry independently of the API key and ignore an old browser result', async () => {
  const { user, signIn, settings, chatGPT, api, button, bridge } = await openSignIn()
  let finish!: () => void
  signIn.start.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ status: 'signed-in', account: { name: 'Stale', email: null, planAccess: true } })
  })).mockImplementationOnce(() => new Promise(() => {}))
  expect(button).toHaveAccessibleDescription(/Sign in through your browser/)
  await user.dblClick(button)
  expect(signIn.start).toHaveBeenCalledTimes(1)
  expect(button).toBeDisabled()
  expect(chatGPT.getByRole('status')).toHaveTextContent('Connecting')
  await user.click(chatGPT.getByRole('button', { name: 'Cancel' }))
  expect(signIn.cancel).toHaveBeenCalledTimes(1)
  expect(chatGPT.getByRole('status')).toHaveTextContent('Disconnected')
  await user.click(button)
  expect(signIn.start).toHaveBeenCalledTimes(2)
  await act(async () => finish())
  expect(chatGPT.queryByText('Stale')).not.toBeInTheDocument()
  expect(chatGPT.getByRole('status')).toHaveTextContent('Connecting')
  expect(api.getByText('••••1234')).toBeVisible()
  expect(settings.testAndSave).not.toHaveBeenCalled()
  expect(settings.disconnect).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Profile' }))
  expect(signIn.cancel).toHaveBeenCalledTimes(2)
})

test('ChatGPT sign-in stays disconnected and allows retry after errors and browser returns', async () => {
  const { user, signIn, chatGPT, button } = await openSignIn()
  signIn.start.mockRejectedValueOnce(new Error('private details'))
  await user.click(button)
  expect(chatGPT.getByText(/Could not complete/)).toBeVisible()
  expect(chatGPT.queryByText(/private details/)).not.toBeInTheDocument()
  for (const [status, message] of [
    ['denied', /declined/], ['timeout', /timed out/], ['error', /Could not complete/],
    ['busy', /in progress/], ['cancelled', /cancelled/], ['invalid', /could not verify/],
    ['unavailable', /Windows credential protection is unavailable/], ['storage-error', /could not save/],
  ] as const) {
    signIn.start.mockResolvedValueOnce({ status })
    await user.click(button)
    expect(chatGPT.getByText(message)).toBeVisible()
    expect(chatGPT.getByRole('status')).toHaveTextContent('Disconnected')
    expect(button).toBeEnabled()
  }
})
