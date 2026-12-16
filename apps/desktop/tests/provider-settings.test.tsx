import { screen, within } from '@testing-library/react'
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

  function expectChatGPTPreview() {
    const chatGPT = within(screen.getByRole('region', { name: 'ChatGPT' }))
    expect(chatGPT.getByRole('status')).toHaveTextContent('Disconnected')
    expect(chatGPT.getByRole('button', { name: 'Sign in with ChatGPT' })).toBeDisabled()
  }

  const api = within(screen.getByRole('region', { name: 'OpenAI API' }))
  expectChatGPTPreview()
  await user.selectOptions(await api.findByRole('combobox', { name: 'Provider' }), 'openai')
  await user.type(api.getByLabelText('API key'), 'test-1234')
  await user.click(api.getByRole('button', { name: 'Test & Save' }))
  expect(settings.testAndSave).toHaveBeenCalledWith('test-1234')
  expect(await api.findByText('••••1234')).toBeVisible()
  expectChatGPTPreview()

  await user.click(api.getByRole('button', { name: 'Replace key' }))
  await user.type(api.getByLabelText('API key'), 'test-5678')
  await user.click(api.getByRole('button', { name: 'Test & Save' }))
  expect(settings.testAndSave).toHaveBeenLastCalledWith('test-5678')
  expect(await api.findByText('••••5678')).toBeVisible()
  expectChatGPTPreview()

  await user.click(api.getByRole('button', { name: 'Disconnect' }))
  expect(settings.disconnect).toHaveBeenCalledTimes(1)
  expect(await api.findByRole('combobox', { name: 'Provider' })).toHaveValue('')
  expectChatGPTPreview()
})

test('ChatGPT previews use sample data and reset without changing the OpenAI API connection', async () => {
  const settings = {
    status: async () => ({ suffix: '1234' }),
    testAndSave: vi.fn(),
    disconnect: vi.fn(),
  }
  vi.stubGlobal('openAISettings', settings)
  const { user, bridge } = setupDesktop()
  await user.click(screen.getByRole('button', { name: 'JR profile and settings' }))
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  const api = within(screen.getByRole('region', { name: 'OpenAI API' }))
  expect(await api.findByText('••••1234')).toBeVisible()
  bridge.listOpenAIModels.mockClear()

  const chatGPT = within(screen.getByRole('region', { name: 'ChatGPT' }))
  const preview = chatGPT.getByRole('combobox', { name: 'Preview state' })
  expect(preview).toHaveValue('disconnected')
  for (const [value, status, action] of [
    ['disconnected', 'Disconnected', 'Sign in with ChatGPT'],
    ['connecting', 'Connecting', 'Cancel'],
    ['signed-in', 'Signed in', 'Allow plan access'],
    ['ready', 'Ready', 'Disconnect'],
    ['error', 'Error', 'Try again'],
  ]) {
    await user.selectOptions(preview, value)
    expect(chatGPT.getByText(/Sample data/i)).toBeVisible()
    expect(chatGPT.getByRole('status')).toHaveTextContent(status)
    expect(chatGPT.getByRole('button', { name: action })).toBeDisabled()
    if (value === 'signed-in' || value === 'ready') {
      expect(chatGPT.getByText(/alex@example\.com/)).toBeVisible()
    } else {
      expect(chatGPT.queryByText(/alex@example\.com/)).not.toBeInTheDocument()
    }
    if (value === 'signed-in') expect(chatGPT.getByText(/Plan permission required/i)).toBeVisible()
    expect(api.getByText('••••1234')).toBeVisible()
  }
  expect(settings.testAndSave).not.toHaveBeenCalled()
  expect(settings.disconnect).not.toHaveBeenCalled()
  expect(bridge.askRedstein).not.toHaveBeenCalled()
  expect(bridge.listOpenAIModels).not.toHaveBeenCalled()
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()

  await user.click(screen.getByRole('button', { name: 'Profile' }))
  await user.click(screen.getByRole('button', { name: 'AI providers' }))
  expect(screen.getByRole('combobox', { name: 'Preview state' })).toHaveValue('disconnected')
})
