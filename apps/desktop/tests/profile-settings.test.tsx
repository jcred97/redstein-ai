import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { ProfileSettings } from '../src/settings/profile/ProfileSettings'
import { setupDesktop } from './desktop'

test('Profile starts blank and lets you edit and clear each optional detail', async () => {
  const user = userEvent.setup()
  render(<ProfileSettings />)

  for (const label of [
    'Full name', 'What should Redstein call you?', 'Birthday', 'Occupation',
    'Country or region', 'Time zone', 'Preferred language', 'About you',
  ]) {
    await user.tab()
    expect(screen.getByLabelText(label)).toHaveFocus()
  }

  for (const [label, value] of [
    ['Full name', 'Alex Smith'],
    ['What should Redstein call you?', 'Alex'],
    ['Birthday', '1995-04-12'],
    ['Occupation', 'Teacher'],
    ['Country or region', 'Philippines'],
    ['Preferred language', 'English'],
    ['About you', 'I enjoy hiking.'],
  ]) {
    const field = screen.getByLabelText(label)
    expect(field).not.toBeRequired()
    expect(field).toHaveValue('')
    await user.type(field, value)
    expect(field).toHaveValue(value)
    await user.clear(field)
    expect(field).toHaveValue('')
  }

  const zone = screen.getByLabelText('Time zone')
  expect(zone).not.toBeRequired()
  expect(zone).toHaveValue('')
  expect(zone).toHaveDisplayValue('Automatic')
  await user.selectOptions(zone, 'Asia/Manila')
  expect(zone).toHaveValue('Asia/Manila')
  await user.selectOptions(zone, '')
  expect(zone).toHaveDisplayValue('Automatic')
})

test('Profile edits are temporary and disappear when leaving the section', async () => {
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: null }) })
  const { user } = setupDesktop()
  await user.click(screen.getByRole('button', { name: 'JR profile and settings' }))
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  await user.click(screen.getByRole('button', { name: 'Profile' }))
  await user.type(screen.getByLabelText('Full name'), 'Alex Smith')
  expect(screen.queryByRole('button', { name: /save/i })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Appearance' }))
  await user.click(screen.getByRole('button', { name: 'Profile' }))
  expect(screen.getByLabelText('Full name')).toHaveValue('')
})
