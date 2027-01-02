import { render, screen, within } from '@testing-library/react'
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

function navigationProfile() {
  const rail = within(screen.getByRole('navigation', { name: 'Main navigation' }))
  return { rail, button: rail.getByRole('button', { name: 'Profile and settings' }) }
}

test.each([
  ['Alex Taylor Smith', 'Lex', 'Alex Taylor Smith', 'AS'],
  ['  élise   van   dijk ', '', 'élise van dijk', 'ÉD'],
  ['   ', '  南 星  ', '南 星', '南星'],
  ['', 'Lex', 'Lex', 'L'],
  ['', '', 'Local profile', ''],
])('Navigation loads the saved profile with full name "%s" and preferred name "%s"', async (fullName, preferredName, label, initials) => {
  const { load } = stubProfile({ ...empty, fullName, preferredName })
  const { user } = setupDesktop()
  const { rail, button } = navigationProfile()
  await user.click(button)
  expect(await rail.findByText(label)).toBeInTheDocument()
  expect(load).toHaveBeenCalledTimes(1)
  if (initials) expect(button).toHaveTextContent(initials)
  else expect(button.querySelector('svg')).toBeInTheDocument()
})

test('opening Profile recovers the navigation name after a failed startup read', async () => {
  const { load } = stubProfile({ ...empty, fullName: 'Sam Lee' })
  load.mockRejectedValueOnce(new Error('Unavailable'))
  const { user } = setupDesktop()
  const { rail, button } = navigationProfile()
  await user.click(button)
  expect(rail.getByText('Local profile')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  await user.click(screen.getByRole('button', { name: 'Profile' }))
  expect(await rail.findByText('Sam Lee')).toBeInTheDocument()
  expect(button).toHaveTextContent('SL')
})

test('Navigation updates the name and initials only after a successful save or clear', async () => {
  const { load, save } = stubProfile({ ...empty, fullName: 'Alex Smith' })
  save.mockResolvedValueOnce({ error: 'Save failed.' })
  const { user } = setupDesktop()
  const { rail, button } = navigationProfile()
  await user.click(button)
  await user.click(screen.getByRole('button', { name: 'Settings' }))
  await user.click(screen.getByRole('button', { name: 'Profile' }))
  const name = await screen.findByLabelText('Full name')
  expect(load).toHaveBeenCalledTimes(2)
  await user.clear(name)
  await user.type(name, 'Jordan Lee')
  expect(rail.getByText('Alex Smith')).toBeInTheDocument()
  expect(button).toHaveTextContent('AS')

  const submit = screen.getByRole('button', { name: 'Save' })
  await user.click(submit)
  expect(await screen.findByText('Save failed.')).toBeVisible()
  expect(rail.getByText('Alex Smith')).toBeInTheDocument()
  expect(button).toHaveTextContent('AS')
  await user.click(submit)
  expect(await rail.findByText('Jordan Lee')).toBeInTheDocument()
  expect(button).toHaveTextContent('JL')

  await user.clear(name)
  await user.click(submit)
  expect(await rail.findByText('Local profile')).toBeInTheDocument()
  expect(button.querySelector('svg')).toBeInTheDocument()
  expect(button).not.toHaveTextContent('JL')
})

test('Profile explains local storage, automatic personalization and how to remove a detail', async () => {
  stubProfile()
  render(<ProfileSettings />)
  const save = await screen.findByRole('button', { name: 'Save' })
  expect(screen.getByText(/All fields are optional.*on this device/)).toBeVisible()
  expect(save).toHaveAccessibleDescription(/Ask Redstein automatically uses relevant saved details in Local and Uncensored chats/)
  expect(save).toHaveAccessibleDescription(/clear the field and save again/)
})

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
  await user.click(screen.getByRole('button', { name: 'Profile and settings' }))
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
