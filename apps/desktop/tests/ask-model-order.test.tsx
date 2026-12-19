import { act, screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

test('Ask API shows its own models immediately and follows Codex ordering when available', async () => {
  type Catalog = Awaited<ReturnType<Window['listCodexModels']>>
  let finish!: (result: Catalog) => void
  const list = vi.fn(() => new Promise<Catalog>(resolve => { finish = resolve }))
  vi.stubGlobal('codexModelPreference', { read: async () => ({ accountKey: 'account', model: null }) })
  vi.stubGlobal('listCodexModels', list)
  const { user } = setupDesktop()
  const trigger = await screen.findByRole('button', { name: 'Select model, current model GPT-6.2 Sol' })
  await user.click(trigger)
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  const providers = within(menu.getByRole('group', { name: 'AI providers' }))
  expect(providers.getByRole('button', { name: 'ChatGPT', pressed: true }).querySelector('svg')).toBeTruthy()
  const connections = within(menu.getByRole('group', { name: 'ChatGPT connection' }))
  expect(connections.getAllByRole('button').map(button => button.textContent)).toEqual(['ChatGPT', 'API'])
  const labels = () => menu.getAllByRole('button', { name: /^GPT-/ }).map(button => button.textContent?.replace('✓', '').trim())
  expect(labels()).toEqual(['GPT-6.2 Sol', 'GPT-6.2 Astra', 'GPT-6 Luna'])
  await act(async () => finish({ status: 'success', models: [
    { id: 'first', model: 'gpt-6.2-astra', displayName: 'GPT-6.2-Astra' },
    { id: 'exclusive', model: 'gpt-6.1-terra', displayName: 'GPT-6.1-Terra' },
    { id: 'last', model: 'gpt-6.2-sol', displayName: 'GPT-6.2-Sol' },
  ] }))
  expect(labels()).toEqual(['GPT-6.2 Astra', 'GPT-6.2 Sol', 'GPT-6 Luna'])
  expect(menu.getByRole('button', { name: 'GPT-6.2 Sol', pressed: true })).toBeEnabled()
  expect(list).toHaveBeenCalledOnce()
})
