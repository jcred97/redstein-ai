import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, onTestFinished, test, vi } from 'vitest'
import { ChatGPTConnectionCard } from '../src/settings/providers/ChatGPTConnectionCard'
import { CodexCliRow } from '../src/settings/providers/CodexCliRow'
import { setupDesktop } from './desktop'

const catalog = { models: [{ slug: 'test-one', displayName: 'First' }, { slug: 'test-two', displayName: 'Second' }] }

function stubDiscovery() {
  const discover = vi.fn<Window['listChatGPTModels']>().mockResolvedValue(catalog)
  vi.stubGlobal('listChatGPTModels', discover)
  return discover
}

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
    expect(chatGPT.getByRole('button', { name: 'Sign in' })).toBeEnabled()
  }

  const api = within(screen.getByRole('region', { name: 'API key' }))
  expectDisconnected()
  await user.click(await api.findByRole('button', { name: 'Add key' }))
  await user.type(api.getByLabelText('API key'), 'test-1234')
  await user.click(api.getByRole('button', { name: 'Test & Save' }))
  expect(settings.testAndSave).toHaveBeenCalledWith('test-1234')
  expect(await api.findByText('••••1234')).toBeVisible()
  expectDisconnected()

  await user.click(api.getByRole('button', { name: 'Manage', expanded: false }))
  await user.click(api.getByRole('button', { name: 'Replace key' }))
  await user.type(api.getByLabelText('API key'), 'test-5678')
  await user.click(api.getByRole('button', { name: 'Test & Save' }))
  expect(settings.testAndSave).toHaveBeenLastCalledWith('test-5678')
  expect(await api.findByText('••••5678')).toBeVisible()
  expectDisconnected()

  await user.click(api.getByRole('button', { name: 'Manage', expanded: false }))
  await user.click(api.getByRole('button', { name: 'Disconnect' }))
  expect(settings.disconnect).toHaveBeenCalledTimes(1)
  expect(await api.findByRole('button', { name: 'Add key' })).toBeEnabled()
  expectDisconnected()
})

async function openSignIn(issue?: 'expired' | 'storage-error') {
  const discover = stubDiscovery()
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
  const api = within(screen.getByRole('region', { name: 'API key' }))
  expect(await api.findByText('••••1234')).toBeVisible()
  bridge.listOpenAIModels.mockClear()
  const chatGPT = within(screen.getByRole('region', { name: 'ChatGPT' }))
  const button = chatGPT.getByRole('button', { name: 'Sign in' })
  expect(discover).not.toHaveBeenCalled()
  return { user, signIn, settings, chatGPT, api, button, bridge, discover }
}

test('OpenAI settings can recheck the Codex CLI version while signed out', async () => {
  const detect = vi.fn<Window['detectCodexCli']>()
    .mockResolvedValueOnce({ status: 'missing' })
    .mockResolvedValueOnce({ status: 'available', version: '0.179.0-alpha.5.1' })
  vi.stubGlobal('detectCodexCli', detect)
  const { user, signIn } = await openSignIn()
  const row = within(screen.getByRole('region', { name: 'Codex CLI' }))
  expect(await row.findByText('Not found')).toBeVisible()
  expect(row.queryByRole('button', { name: 'Test connection' })).not.toBeInTheDocument()
  expect(row.queryByRole('button', { name: 'Test with ChatGPT' })).not.toBeInTheDocument()
  expect(row.queryByRole('button', { name: 'Load models' })).not.toBeInTheDocument()
  await user.click(row.getByRole('button', { name: 'Check again' }))
  expect(await row.findByText('Version 0.179.0-alpha.5.1')).toBeVisible()
  expect(row.getByRole('status')).toHaveTextContent('Installed')
  expect(detect).toHaveBeenCalledTimes(2)
  expect(signIn.start).not.toHaveBeenCalled()
})

test.each([
  ['timeout', 'Timed out'],
  ['unreadable', 'Version unreadable'],
  ['unavailable', 'Unavailable'],
])('Codex CLI displays %s after checking', async (status, label) => {
  vi.stubGlobal('detectCodexCli', async () => ({ status }))
  render(<CodexCliRow />)
  expect(screen.getByRole('status')).toHaveTextContent('Checking…')
  expect(screen.getByRole('button', { name: 'Check again' })).toBeDisabled()
  expect(await screen.findByText(label)).toBeVisible()
})

test('Codex connection test runs only on request and allows retry while signed out', async () => {
  vi.stubGlobal('detectCodexCli', async () => ({ status: 'available', version: '0.179.0' }))
  let finish!: () => void
  const check = vi.fn<Window['testCodexConnection']>()
    .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ status: 'timeout' }) }))
    .mockResolvedValueOnce({ status: 'success' })
  vi.stubGlobal('testCodexConnection', check)
  const { user, signIn, bridge } = await openSignIn()
  const row = within(screen.getByRole('region', { name: 'Codex CLI' }))
  const button = row.getByRole('button', { name: 'Test connection' })
  const recheck = row.getByRole('button', { name: 'Check again' })
  expect(check).not.toHaveBeenCalled()
  await user.click(button)
  expect(button).toBeDisabled()
  expect(recheck).toBeDisabled()
  expect(row.getByRole('button', { name: 'Test with ChatGPT' })).toBeDisabled()
  expect(row.getByText(/Connecting to the local Codex/)).toBeVisible()
  await act(async () => finish())
  expect(row.getByRole('alert')).toHaveTextContent('too long')
  await user.click(button)
  expect(await row.findByText(/Connection successful/)).toHaveTextContent('has stopped')
  expect(row.queryByRole('alert')).not.toBeInTheDocument()
  await user.click(recheck)
  expect(row.queryByText(/Connection successful/)).not.toBeInTheDocument()
  expect(check.mock.calls).toEqual([[], []])
  expect(signIn.start).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('disconnecting ChatGPT clears the loaded Codex count even with a saved API key', async () => {
  vi.stubGlobal('detectCodexCli', async () => ({ status: 'available', version: '0.179.0' }))
  const models = [{ id: 'sample', model: 'sample', displayName: 'Sample' }]
  vi.stubGlobal('listCodexModels', async () => ({ status: 'success', models }))
  const { user, signIn, button, chatGPT, api } = await openSignIn()
  signIn.start.mockResolvedValueOnce({ status: 'signed-in', account: { planAccess: true, name: null, email: null } })
  signIn.disconnect.mockResolvedValueOnce({ status: 'disconnected' })
  await user.click(button)
  await user.click(screen.getByRole('button', { name: 'Load models' }))
  expect(await screen.findByText(/1 model listed/)).toBeVisible()
  await user.click(chatGPT.getByRole('button', { name: 'Disconnect ChatGPT' }))
  await waitFor(() => expect(screen.queryByText(/1 model listed/)).not.toBeInTheDocument())
  expect(api.getByText('••••1234')).toBeVisible()
})

test('Codex loads only on request, reports an empty catalog and lets the user retry', async () => {
  vi.stubGlobal('detectCodexCli', async () => ({ status: 'available', version: '0.179.0' }))
  const model = { id: 'one', model: 'one', displayName: 'First' }
  const load = vi.fn<Window['listCodexModels']>()
    .mockResolvedValueOnce({ status: 'unauthorized' })
    .mockRejectedValueOnce(new Error('private'))
    .mockResolvedValueOnce({ status: 'success', models: [] })
    .mockResolvedValueOnce({ status: 'success', models: [model] })
  vi.stubGlobal('listCodexModels', load)
  const user = userEvent.setup()
  const { rerender } = render(<CodexCliRow />)
  const button = await screen.findByRole('button', { name: 'Load models' })
  expect(load).not.toHaveBeenCalled()
  await user.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent('Sign in to ChatGPT with plan access')
  await user.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not load Codex models')
  expect(screen.queryByText(/private/)).not.toBeInTheDocument()
  await user.click(button)
  expect(await screen.findByText('The Codex catalog is empty.')).toBeVisible()
  await user.click(button)
  expect(await screen.findByText('1 model listed. Model access is unverified.')).toBeVisible()
  rerender(<CodexCliRow catalogRevision={1} />)
  expect(screen.queryByText(/model listed/)).not.toBeInTheDocument()
  expect(load.mock.calls).toEqual([[true], [true], [true], [true]])
})

test('loading disables competing Codex actions and ignores a previous session’s late result', async () => {
  vi.stubGlobal('detectCodexCli', async () => ({ status: 'available', version: '0.179.0' }))
  const models = ['one', 'two'].map(id => ({ id, model: id, displayName: id }))
  let finish!: () => void
  const load = vi.fn<Window['listCodexModels']>()
    .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ status: 'success', models: [] }) }))
    .mockResolvedValueOnce({ status: 'success', models })
  vi.stubGlobal('listCodexModels', load)
  const user = userEvent.setup()
  const { rerender } = render(<CodexCliRow />)
  const button = await screen.findByRole('button', { name: 'Load models' })
  await user.click(button)
  expect(screen.getByText(/Loading Codex models/)).toBeVisible()
  for (const action of screen.getAllByRole('button')) expect(action).toBeDisabled()
  rerender(<CodexCliRow catalogRevision={1} />)
  await user.click(button)
  await act(async () => finish())
  expect(screen.getByText(/2 models listed/)).toBeVisible()
  expect(screen.queryByText(/catalog is empty/)).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Check again' }))
  expect(screen.queryByText(/2 models listed/)).not.toBeInTheDocument()
})

test('Codex plan check explains the sign-in requirement even with an API key saved', async () => {
  vi.stubGlobal('detectCodexCli', async () => ({ status: 'available', version: '0.179.0' }))
  const plan = vi.fn<Window['testCodexPlan']>().mockResolvedValue({ status: 'unauthorized' })
  vi.stubGlobal('testCodexPlan', plan)
  const { user, bridge, signIn } = await openSignIn()
  const row = within(screen.getByRole('region', { name: 'Codex CLI' }))
  expect(plan).not.toHaveBeenCalled()
  await user.click(row.getByRole('button', { name: 'Test with ChatGPT' }))
  expect(await row.findByRole('alert')).toHaveTextContent(/Sign in to ChatGPT with plan access.*saved API key/)
  expect(plan.mock.calls).toEqual([[]])
  expect(signIn.start).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('Codex plan check requires the verified bundle and distinguishes startup from model access', async () => {
  vi.stubGlobal('detectCodexCli', async () => ({ status: 'available', version: '0.179.0' }))
  let finish!: () => void
  const plan = vi.fn<Window['testCodexPlan']>()
    .mockResolvedValueOnce({ status: 'unverified' })
    .mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve({ status: 'success' }) }))
  vi.stubGlobal('testCodexPlan', plan)
  const user = userEvent.setup()
  render(<CodexCliRow />)
  const button = await screen.findByRole('button', { name: 'Test with ChatGPT' })
  await user.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent('verified Codex CLI bundled with Redstein')
  await user.click(button)
  expect(screen.getByText(/Checking the ChatGPT session/)).toBeVisible()
  for (const action of screen.getAllByRole('button')) expect(action).toBeDisabled()
  await act(async () => finish())
  expect(screen.getByText(/started with your ChatGPT session and stopped/)).toHaveTextContent('did not verify model access')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  expect(button).toBeEnabled()
})

test.each([
  ['missing', 'not found'],
  ['invalid', 'unexpected response'],
  ['busy', 'already running'],
  ['failed', 'Could not start'],
  ['rejected', 'Could not start'],
])('Codex connection test explains %s without exposing diagnostics', async (status, message) => {
  vi.stubGlobal('detectCodexCli', async () => ({ status: 'available', version: '0.179.0' }))
  vi.stubGlobal('testCodexConnection', async () => {
    if (status === 'rejected') throw new Error('private')
    return { status }
  })
  const user = userEvent.setup()
  render(<CodexCliRow />)
  const button = await screen.findByRole('button', { name: 'Test connection' })
  await user.click(button)
  expect(await screen.findByRole('alert')).toHaveTextContent(message)
  expect(screen.queryByText(/private/)).not.toBeInTheDocument()
  expect(button).toBeEnabled()
})

test('switching settings sections focuses the heading and discards an unsaved replacement key', async () => {
  const { user, api, settings } = await openSignIn()
  const navigation = within(screen.getByRole('navigation', { name: 'Settings sections' }))
  await user.click(api.getByRole('button', { name: 'Manage', expanded: false }))
  await user.click(api.getByRole('button', { name: 'Replace key' }))
  await user.type(api.getByLabelText('API key'), 'test-unsaved')

  for (const name of ['Profile', 'Appearance', 'AI connections']) {
    await user.click(navigation.getByRole('button', { name }))
    expect(navigation.getByRole('button', { current: 'page' })).toHaveAccessibleName(name)
    expect(screen.getByRole('heading', { level: 1, name })).toHaveFocus()
  }

  expect(await screen.findByText('••••1234')).toBeVisible()
  await user.click(screen.getByRole('button', { name: 'Manage', expanded: false }))
  await user.click(screen.getByRole('button', { name: 'Replace key' }))
  expect(screen.getByLabelText('API key', { selector: 'input' })).toHaveValue('')
  expect(settings.testAndSave).not.toHaveBeenCalled()
})

test.each([
  { planAccess: true, label: 'Granted' },
  { planAccess: false, label: 'Not granted' },
])('a verified account shows plan access as $label without enabling chat or changing the API key', async ({ planAccess, label }) => {
  const { user, signIn, chatGPT, button, api, settings, bridge, discover } = await openSignIn()
  const account = { name: 'Alex Smith', email: 'alex@example.com', planAccess }
  signIn.start.mockResolvedValueOnce({ status: 'signed-in', account })
  await user.click(button)
  expect(chatGPT.getByRole('status')).toHaveTextContent('Signed in')
  expect(chatGPT.getByText(account.name)).toBeVisible()
  expect(chatGPT.getByText(account.email)).toBeVisible()
  expect(chatGPT.getByText('ChatGPT plan access')).toBeVisible()
  expect(chatGPT.getByText(label)).toBeVisible()
  expect(discover).toHaveBeenCalledTimes(planAccess ? 1 : 0)
  if (planAccess) expect(await chatGPT.findByText('2 models')).toBeVisible()
  else expect(chatGPT.queryByText('Available models')).not.toBeInTheDocument()
  expect(screen.getByText(/sign-in and API key are encrypted on this PC/)).toBeVisible()
  expect(chatGPT.getByText('Completed ChatGPT replies are saved on this PC.')).toBeVisible()
  expect(chatGPT.getByRole('button', { name: 'Disconnect ChatGPT' })).toHaveAccessibleDescription(/only your ChatGPT sign-in on this PC/)
  expect(api.getByText('••••1234')).toBeVisible()
  expect(settings.testAndSave).not.toHaveBeenCalled()
  expect(settings.disconnect).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Profile' }))
  signIn.account.mockResolvedValue({ ...account, name: null })
  await user.click(screen.getByRole('button', { name: 'AI connections' }))
  expect(await screen.findByText(account.email)).toBeVisible()
  expect(screen.getByText(label)).toBeVisible()
  expect(screen.queryByText(account.name)).not.toBeInTheDocument()
  expect(signIn.start).toHaveBeenCalledTimes(1)
  expect(signIn.cancel).not.toHaveBeenCalled()
})

const connected = { name: 'Alex', email: null, planAccess: true }

test('Manage usage opens ChatGPT settings only on request and allows retry after a browser failure', async () => {
  const openUsage = vi.fn().mockResolvedValueOnce(false).mockRejectedValueOnce(new Error('private details')).mockResolvedValueOnce(true)
  vi.stubGlobal('openChatGPTUsage', openUsage)
  const { user, signIn, chatGPT, button, discover, bridge } = await openSignIn()
  expect(chatGPT.queryByRole('button', { name: 'Manage usage' })).toBeNull()
  signIn.start.mockResolvedValueOnce({ status: 'signed-in', account: connected })
  await user.click(button)
  const manage = chatGPT.getByRole('button', { name: 'Manage usage' })
  expect(openUsage).not.toHaveBeenCalled()
  for (let i = 0; i < 2; i++) {
    await user.click(manage)
    expect(await chatGPT.findByRole('alert')).toHaveTextContent('Could not open ChatGPT usage settings. Try again.')
  }
  await user.click(manage)
  expect(chatGPT.queryByRole('alert')).toBeNull()
  expect(openUsage.mock.calls).toEqual([[], [], []])
  expect(discover).toHaveBeenCalledTimes(1)
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
})

test('model discovery ignores a previous account’s late response after reconnecting', async () => {
  const { user, signIn, chatGPT, button, discover, bridge } = await openSignIn()
  let finish!: () => void
  discover.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve(catalog) }))
    .mockResolvedValueOnce({ models: catalog.models.slice(0, 1) })
  signIn.start.mockResolvedValueOnce({ status: 'signed-in', account: connected })
    .mockResolvedValueOnce({ status: 'signed-in', account: { ...connected, name: 'Taylor' } })
  signIn.disconnect.mockResolvedValueOnce({ status: 'disconnected' })
  await user.click(button)
  expect(chatGPT.getByText('Loading…')).toBeVisible()
  await user.click(chatGPT.getByRole('button', { name: 'Disconnect ChatGPT' }))
  expect(chatGPT.queryByText('Available models')).not.toBeInTheDocument()
  await user.click(chatGPT.getByRole('button', { name: 'Sign in' }))
  expect(await chatGPT.findByText('1 model')).toBeVisible()
  await act(async () => finish())
  expect(chatGPT.getByText('1 model')).toBeVisible()
  expect(chatGPT.queryByText('2 models')).not.toBeInTheDocument()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
})

test('model discovery failures can be retried and an empty catalog is distinct from failure', async () => {
  const { user, signIn, chatGPT, button, discover, bridge } = await openSignIn()
  discover.mockResolvedValueOnce({ error: 'private details' }).mockRejectedValueOnce(new Error('private details'))
    .mockResolvedValueOnce({ models: [] })
  signIn.start.mockResolvedValueOnce({ status: 'signed-in', account: connected })
  await user.click(button)
  for (let attempt = 0; attempt < 2; attempt++) {
    expect(await chatGPT.findByText(/Could not load models/)).toBeVisible()
    expect(chatGPT.queryByText(/private details/)).not.toBeInTheDocument()
    await user.click(chatGPT.getByRole('button', { name: 'Retry' }))
  }
  expect(await chatGPT.findByText('None available')).toBeVisible()
  expect(chatGPT.getByRole('status')).toHaveTextContent('Signed in')
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
})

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
  expect(chatGPT.getByRole('button', { name: 'Sign in' })).toBeEnabled()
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
  stubDiscovery()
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
  expect(screen.getByText('2 models')).toBeVisible()
  account.mockResolvedValueOnce({ ...connected, planAccess: false }).mockResolvedValueOnce({ status: 'expired' })
  await act(async () => { await vi.advanceTimersByTimeAsync(60_000) })
  expect(screen.getByText('Not granted')).toBeVisible()
  expect(screen.queryByText('Available models')).not.toBeInTheDocument()
  expect(screen.getByRole('status')).toHaveTextContent('Signed in')
  await act(async () => { window.dispatchEvent(new Event('focus')) })
  expect(screen.getByRole('button', { name: 'Sign in' })).toHaveAccessibleDescription(/session expired/)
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

test('Local checks Ollama on opening, groups installed models and refreshes without contacting OpenAI', async () => {
  const standard = 'qwen3:8b'
  const uncensored = 'example/qwen3-abliterated:8b'
  const list = vi.fn<Window['listOllamaModels']>()
    .mockResolvedValueOnce({ models: [
      { name: uncensored, size: 5_100_000_000, category: 'uncensored' },
      { name: standard, size: 5_200_000_000, category: 'standard', quantization: 'Q4_K_M', parameterSize: '8B' },
    ] })
    .mockResolvedValueOnce({ models: [] })
  vi.stubGlobal('listOllamaModels', list)
  const { user, bridge, discover, settings } = await openSignIn()
  expect(list).not.toHaveBeenCalled()
  await user.click(screen.getByRole('button', { name: 'Local' }))
  expect(screen.getByRole('heading', { name: 'Ollama' })).toBeVisible()
  const standardModels = within(await screen.findByRole('region', { name: 'Standard' }))
  const uncensoredModels = within(screen.getByRole('region', { name: 'Uncensored' }))
  expect(standardModels.getByText(standard)).toBeVisible()
  expect(uncensoredModels.getByText(uncensored)).toBeVisible()
  expect(list).toHaveBeenCalledTimes(1)

  await user.click(screen.getByRole('button', { name: 'Refresh' }))
  expect(await screen.findByText('No models installed.')).toBeVisible()
  expect(screen.queryByText(standard)).toBeNull()
  expect(screen.queryByText(uncensored)).toBeNull()
  expect(list).toHaveBeenCalledTimes(2)
  expect(discover).not.toHaveBeenCalled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.askChatGPT).not.toHaveBeenCalled()
  expect(settings.testAndSave).not.toHaveBeenCalled()
  expect(settings.disconnect).not.toHaveBeenCalled()
})

test('Local shows an Ollama error and retries only on request', async () => {
  const error = 'Could not reach Ollama. Start Ollama and try again.'
  const list = vi.fn<Window['listOllamaModels']>()
    .mockResolvedValueOnce({ error })
    .mockResolvedValueOnce({ models: [] })
  vi.stubGlobal('listOllamaModels', list)
  const { user } = await openSignIn()
  await user.click(screen.getByRole('button', { name: 'Local' }))
  expect(await screen.findByText(error)).toBeVisible()
  expect(screen.queryByText('No models installed.')).toBeNull()
  expect(list).toHaveBeenCalledTimes(1)
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByText('No models installed.')).toBeVisible()
  expect(screen.queryByText(error)).toBeNull()
  expect(list).toHaveBeenCalledTimes(2)
})

test('provider previews leave OpenAI credentials alone and clear unsaved changes', async () => {
  const { user, api, settings, bridge } = await openSignIn()
  const tabs = within(screen.getByRole('group', { name: 'AI providers' }))
  expect(tabs.getAllByRole('button')).toHaveLength(4)
  expect(tabs.queryByRole('button', { name: /Uncensored/ })).toBeNull()
  await user.click(api.getByRole('button', { name: 'Manage' }))
  await user.click(api.getByRole('button', { name: 'Replace key' }))
  await user.type(api.getByLabelText('API key'), 'test-unsaved')
  for (const name of ['Anthropic', 'Google']) {
    await user.click(tabs.getByRole('button', { name: `${name} (preview)` }))
    expect(screen.getByRole('heading', { name })).toBeVisible()
    expect(screen.getByText(/Preview only/)).toBeVisible()
    expect(screen.queryByLabelText('API key')).not.toBeInTheDocument()
  }
  await user.click(tabs.getByRole('button', { name: 'OpenAI' }))
  expect(await screen.findByText('••••1234')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Manage', expanded: false })).toBeVisible()
  expect(settings.testAndSave).not.toHaveBeenCalled()
  expect(settings.disconnect).not.toHaveBeenCalled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
})
