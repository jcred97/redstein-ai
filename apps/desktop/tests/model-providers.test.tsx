import { fireEvent, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { setupDesktop } from './desktop'

async function openPicker(message = '') {
  const desktop = setupDesktop()
  if (message) await desktop.user.type(screen.getByRole('textbox', { name: 'Message Redstein' }), message)
  const trigger = await screen.findByRole('button', { name: 'Select model, current model GPT-6.2 Sol' })
  await desktop.user.click(trigger)
  const picker = screen.getByRole('group', { name: 'Select model' })
  return { ...desktop, trigger, picker, menu: within(picker) }
}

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
