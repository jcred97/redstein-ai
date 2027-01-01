import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import type { LocalProfile } from '../src/bridge/profile'
import { ProfileSettings } from '../src/settings/profile/ProfileSettings'
import { setupDesktop } from './desktop'

const empty: LocalProfile = {
  fullName: '', preferredName: '', birthday: '', occupation: '', country: '', timeZone: '', language: '', about: '',
}

function stubProfile(initial = empty) {
  let profile = initial
  const load = vi.fn<Window['localProfile']['load']>(async () => ({ profile }))
  const save = vi.fn<Window['localProfile']['save']>(async value => {
    profile = value
    return { profile }
  })
  vi.stubGlobal('localProfile', { load, save })
  return { load, save }
}

test('Profile starts blank and lets you edit and clear each optional detail', async () => {
  const { save } = stubProfile()
  const user = userEvent.setup()
  render(<ProfileSettings />)
  await screen.findByLabelText('Full name')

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
    if (label !== 'Birthday') expect(field).toHaveAttribute('maxlength', label === 'About you' ? '4000' : '200')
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
  expect(save).not.toHaveBeenCalled()
})

test('Profile restores only explicitly saved details, including cleared fields', async () => {
  const original = {
    fullName: 'Alex Smith', preferredName: 'Alex', birthday: '1995-04-12', occupation: 'Teacher',
    country: 'Philippines', timeZone: 'Asia/Manila', language: 'English', about: 'I enjoy hiking.',
  }
  const { save } = stubProfile(original)
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: null }) })
  const { user } = setupDesktop()
  await user.click(screen.getByRole('button', { name: 'JR profile and settings' }))
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  await user.click(screen.getByRole('button', { name: 'Profile' }))
  expect(await screen.findByLabelText('Full name')).toHaveValue(original.fullName)
  await user.clear(screen.getByLabelText('Birthday'))
  await user.selectOptions(screen.getByLabelText('Time zone'), '')
  await user.type(screen.getByLabelText('Occupation'), ' and writer')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(save).toHaveBeenCalledExactlyOnceWith({ ...original, birthday: '', timeZone: '', occupation: 'Teacher and writer' })
  expect(await screen.findByText('Profile saved.')).toBeVisible()
  await user.clear(screen.getByLabelText('Full name'))
  expect(screen.queryByText('Profile saved.')).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Appearance' }))
  await user.click(screen.getByRole('button', { name: 'Profile' }))
  expect(await screen.findByLabelText('Full name')).toHaveValue(original.fullName)
  expect(screen.getByLabelText('Birthday')).toHaveValue('')
  expect(screen.getByLabelText('Time zone')).toHaveDisplayValue('Automatic')
  expect(screen.getByLabelText('Occupation')).toHaveValue('Teacher and writer')
  expect(save).toHaveBeenCalledTimes(1)
})

test('Profile prevents overwrites while loading or after a failed load and allows retry', async () => {
  const { load } = stubProfile({ ...empty, preferredName: 'Alex' })
  load.mockResolvedValueOnce({ error: 'Profile unavailable.' })
  const user = userEvent.setup()
  render(<ProfileSettings />)
  expect(screen.getByRole('status')).toHaveTextContent('Loading profile')
  expect(screen.queryByLabelText('Full name')).not.toBeInTheDocument()
  expect(await screen.findByRole('alert')).toHaveTextContent('Profile unavailable.')
  expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByLabelText('What should Redstein call you?')).toHaveValue('Alex')
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})

test('Profile blocks duplicate saves and keeps edits available after a failed save', async () => {
  const { save } = stubProfile()
  let fail!: () => void
  save.mockImplementationOnce(() => new Promise(resolve => { fail = () => resolve({ error: 'Save failed.' }) }))
  const user = userEvent.setup()
  render(<ProfileSettings />)
  const name = await screen.findByLabelText('Full name')
  await user.type(name, 'Alex')
  await user.dblClick(screen.getByRole('button', { name: 'Save' }))
  expect(save).toHaveBeenCalledTimes(1)
  expect(name).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled()
  fail()
  expect(await screen.findByRole('alert')).toHaveTextContent('Save failed.')
  expect(name).toBeEnabled()
  expect(name).toHaveValue('Alex')
  await user.click(screen.getByRole('button', { name: 'Save' }))
  expect(await screen.findByText('Profile saved.')).toBeVisible()
  expect(screen.queryByRole('alert')).not.toBeInTheDocument()
})
