import { screen, within } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { setupDesktop } from './desktop'

const standard = {
  id: '4a6f1200-13c5-4051-b30b-d1db8d471e51', name: 'Redstein Standard', redsteinStandard: true,
  category: 'standard', status: 'available', quantization: 'Q4_K_M',
}
const other = { id: 'df619584-438d-4071-8bfa-fdaac5d0695b', name: 'Home', category: 'standard', status: 'available' }
const label = 'Redstein Standard · llama.cpp'

async function openLocal(loaded?: string, coding = false, entry = standard) {
  const library = {
    runtimeStatus: async () => loaded ? { phase: 'ready', id: loaded } : { phase: 'idle' },
    list: async () => ({ models: [other, entry] }), load: vi.fn(),
  }
  vi.stubGlobal('localModelLibrary', library)
  vi.stubGlobal('listOllamaModels', async () => ({ models: [{ name: 'qwen3:8b', size: 5_200_000_000, category: 'standard' }] }))
  const { user, bridge } = setupDesktop()
  if (coding) await user.click(screen.getByRole('button', { name: 'Coding' }))
  const trigger = await screen.findByRole('button', { name: /Select model/ })
  await user.click(trigger)
  const menu = within(screen.getByRole('group', { name: 'Select model' }))
  await user.click(menu.getByRole('button', { name: 'Local' }))
  await menu.findByRole('button', { name: 'Qwen 3' })
  return { user, bridge, library, trigger, menu }
}

test('browsing Local preserves cloud selection until Enter picks the unloaded Ask default', async () => {
  const { user, bridge, library, trigger, menu } = await openLocal()
  const row = await menu.findByRole('button', { name: label })
  expect(row).toHaveTextContent('Default · Not loaded')
  expect(row.previousElementSibling).toBeNull()
  expect(trigger).toHaveAccessibleName('Select model, current model GPT-6.2 Sol')
  expect(localStorage.getItem('llama-cpp.chatModel')).toBeNull()
  await user.type(menu.getByRole('searchbox'), '{Enter}')
  await screen.findByText('Load Redstein Standard in Settings → AI connections → Local to send a message.')
  expect(localStorage.getItem('llama-cpp.chatModel')).toBe(standard.id)
  await user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), 'Draft')
  expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled()
  expect(library.load).not.toHaveBeenCalled()
  expect(bridge.askLlama).not.toHaveBeenCalled()
  expect(bridge.askOllama).not.toHaveBeenCalled()
})

test('the loaded default appears once and stays out of Uncensored', async () => {
  const { user, menu } = await openLocal(standard.id)
  const row = await menu.findByRole('button', { name: label })
  expect(row).toHaveTextContent('Default')
  expect(row).not.toHaveTextContent('Not loaded')
  await user.click(menu.getByRole('button', { name: 'Uncensored' }))
  expect(menu.queryByRole('button', { name: label })).toBeNull()
})

test('another loaded Local model remains selectable and empty Enter preserves it', async () => {
  const { user, menu } = await openLocal(other.id)
  expect(await menu.findByRole('button', { name: label })).toHaveTextContent('Not loaded')
  await user.click(menu.getByRole('button', { name: 'Home · llama.cpp' }))
  await user.click(await screen.findByRole('button', { name: /current model Home · llama.cpp/ }))
  const reopened = within(screen.getByRole('group', { name: 'Select model' }))
  await reopened.findByRole('button', { name: label })
  await user.type(reopened.getByRole('searchbox'), '{Enter}')
  expect(localStorage.getItem('llama-cpp.chatModel')).toBe(other.id)
  expect(reopened.getByRole('button', { name: 'Home · llama.cpp' })).toHaveAttribute('aria-pressed', 'true')
})

test('Coding still lists only the loaded library model', async () => {
  const { menu } = await openLocal(other.id, true)
  await menu.findByRole('button', { name: 'Home · llama.cpp' })
  expect(menu.queryByRole('button', { name: label })).toBeNull()
})

test('an unavailable registration does not appear as a default', async () => {
  const { menu } = await openLocal(other.id, false, { ...standard, status: 'missing' })
  await menu.findByRole('button', { name: 'Home · llama.cpp' })
  expect(menu.queryByRole('button', { name: label })).toBeNull()
})
