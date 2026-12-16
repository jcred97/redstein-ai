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
    expect(chatGPT.getByText('Disconnected')).toBeVisible()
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
