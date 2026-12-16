import { act, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

test('ChatGPT stays disconnected while the OpenAI API key is saved, replaced and disconnected', async () => {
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

async function openSignIn() {
  const settings = {
    status: async () => ({ suffix: '1234' }),
    testAndSave: vi.fn(),
    disconnect: vi.fn(),
  }
  const signIn = {
    start: vi.fn<Window['chatGPTSignIn']['start']>(),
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

test('ChatGPT can cancel and retry independently of the API key and ignore an old browser result', async () => {
  const { user, signIn, settings, chatGPT, api, button, bridge } = await openSignIn()
  let finish!: () => void
  signIn.start.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ status: 'returned' })
  })).mockImplementationOnce(() => new Promise(() => {}))
  expect(button).toHaveAccessibleDescription(/Cancel before approving access/)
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
  expect(chatGPT.getByText(/Could not start/)).toBeVisible()
  expect(chatGPT.queryByText(/private details/)).not.toBeInTheDocument()
  for (const [status, message] of [
    ['denied', /declined/], ['timeout', /timed out/], ['error', /Could not start/],
    ['busy', /in progress/], ['cancelled', /cancelled/], ['returned', /No account was connected/],
  ] as const) {
    signIn.start.mockResolvedValueOnce({ status })
    await user.click(button)
    expect(chatGPT.getByText(message)).toBeVisible()
    expect(chatGPT.getByRole('status')).toHaveTextContent('Disconnected')
    expect(button).toBeEnabled()
  }
})
