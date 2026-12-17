import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { setupDesktop } from './desktop'

const file = { name: 'plan.txt', size: 4, mime: 'text/plain' }
const instructions = 'Use pesos.'
const context = { instructions, files: [{ ...file, id: 'plan' }] }
const button = (name: string) => screen.getByRole('button', { name })
const composer = () => screen.getByRole<HTMLTextAreaElement>('textbox', { name: 'Message Redstein' })

async function setupContext(empty = false) {
  const desktop = setupDesktop()
  const api = desktop.bridge.desktopChats
  desktop.projects.set('trip', 'Travel')
  desktop.projects.set('work', 'Work')
  api.projectContext.mockImplementation(async id =>
    !empty && id === 'trip' ? context : { instructions: '', files: [] })
  api.projectFile.mockResolvedValue({ ...file, data: btoa('Cebu') })
  desktop.remount()
  await desktop.user.click(await screen.findByRole('button', { name: 'Travel' }))
  await waitFor(() => expect(api.projectContext).toHaveBeenCalledWith('trip'))
  return { ...desktop, api }
}

test('project instructions and files can be saved, previewed and removed without sending a message', async () => {
  const { api, user, requests } = await setupContext(true)
  api.saveInstructions.mockResolvedValue({ instructions, files: [] })
  api.addProjectFiles.mockResolvedValue(context)
  api.removeProjectFile.mockResolvedValue({ instructions, files: [] })
  await user.click(button('Project context'))
  const panel = within(await screen.findByRole('dialog', { name: 'Project context' }))
  await user.type(panel.getByLabelText('Project instructions'), instructions)
  await user.click(button('Save instructions'))
  expect(api.saveInstructions).toHaveBeenCalledWith('trip', instructions)
  await user.upload(panel.getByLabelText('Choose project files'), new File(['Cebu'], file.name))
  await user.click(await panel.findByRole('button', { name: 'Preview plan.txt' }))
  expect(api.addProjectFiles).toHaveBeenCalledWith('trip', [{ ...file, data: btoa('Cebu') }])
  expect(api.projectFile).toHaveBeenCalledWith('trip', 'plan')
  expect(await screen.findByRole('dialog', { name: 'Attachment preview' })).toHaveTextContent('Cebu')
  await user.click(button('Close preview'))
  await user.click(button('Remove plan.txt'))
  expect(api.removeProjectFile).not.toHaveBeenCalled()
  await user.click(button('Remove file'))
  expect(api.removeProjectFile).toHaveBeenCalledWith('trip', 'plan')
  expect(panel.queryByText(file.name)).toBeNull()
  await user.click(button('Done'))
  expect(composer()).toHaveValue('')
  expect(requests).toHaveLength(0)
  expect(api.save).not.toHaveBeenCalled()
})

test('project context stays out of the message until selected and does not follow the user to another project', async () => {
  const { api, user, requests } = await setupContext()
  await user.type(composer(), 'Budget?')
  await user.click(button('Use project context'))
  const panel = within(await screen.findByRole('dialog', { name: 'Add project context' }))
  expect(button('Add to message')).toBeDisabled()
  for (const name of ['Project instructions', 'plan.txt']) {
    const box = panel.getByRole('checkbox', { name })
    expect(box).not.toBeChecked()
    await user.click(box)
  }
  expect(api.projectFile).not.toHaveBeenCalled()
  await user.click(button('Add to message'))
  await screen.findByRole('button', { name: 'Remove plan.txt' })
  expect(api.projectFile).toHaveBeenCalledWith('trip', 'plan')
  expect(composer()).toHaveValue('Budget?\n\n' + instructions)
  expect(requests).toHaveLength(0)
  expect(api.save).not.toHaveBeenCalled()
  await user.click(button('Work'))
  await waitFor(() => expect(api.projectContext).toHaveBeenCalledWith('work'))
  expect(composer()).toHaveValue('')
  expect(screen.queryByText(file.name)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Use project context' })).toBeNull()
  await user.click(button('Travel'))
  expect(composer().value).toContain(instructions)
  expect(button('Remove plan.txt')).toBeVisible()
})

test('sent copies use normal chat storage and a fresh chat can reuse the library independently', async () => {
  const { api, user, requests, finish } = await setupContext()
  await user.type(composer(), 'Plan a trip.')
  await user.click(button('Use project context'))
  await user.click(screen.getByRole('checkbox', { name: 'Project instructions' }))
  await user.click(screen.getByRole('checkbox', { name: 'plan.txt' }))
  await user.click(button('Add to message'))
  await user.click(await screen.findByRole('button', { name: 'Send message' }))
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(requests[0].question).toBe('Plan a trip.\n\nUse pesos.')
  expect(api.save.mock.calls[0][5]).toEqual([{ ...file, data: btoa('Cebu') }])
  expect(api.save.mock.calls[0][6]).toBe('trip')
  finish(0, 'Done')
  await waitFor(() => expect(api.save).toHaveBeenCalledTimes(2))
  await user.click(button('New chat'))
  expect(await screen.findByRole('button', { name: 'Use project context' })).toBeEnabled()
  expect(composer()).toHaveValue('')
  expect(screen.queryByText(file.name)).toBeNull()
  await user.type(composer(), 'Another question{Enter}')
  await waitFor(() => expect(requests).toHaveLength(2))
  expect(requests[1].question).toBe('Another question')
  expect(api.save.mock.calls[2][5]).toBeUndefined()
})

test('canceling while a project file loads keeps late results out of the draft', async () => {
  const { api, user } = await setupContext()
  let finish!: () => void
  api.projectFile.mockImplementationOnce(() => new Promise(resolve => {
    finish = () => resolve({ ...file, data: btoa('Cebu') })
  }))
  await user.type(composer(), 'Keep this draft')
  await user.click(button('Use project context'))
  const dialog = screen.getByRole('dialog', { name: 'Add project context' })
  await user.click(within(dialog).getByRole('checkbox', { name: 'Project instructions' }))
  await user.click(within(dialog).getByRole('checkbox', { name: file.name }))
  await user.click(button('Add to message'))
  expect(api.projectFile).toHaveBeenCalledWith('trip', 'plan')
  fireEvent(dialog, new Event('cancel', { cancelable: true }))
  expect(dialog).not.toBeInTheDocument()
  await act(async () => finish())
  expect(composer()).toHaveValue('Keep this draft')
  expect(screen.queryByText(file.name)).toBeNull()
})

test('project files and ordinary attachments share the message file limit', async () => {
  const { api, user, requests } = await setupContext()
  const files = [1, 2, 3, 4].map(i => new File(['sample'], i + '.txt'))
  await user.upload(screen.getByLabelText('Choose attachments'), files)
  await screen.findByText('4.txt')
  await user.click(button('Use project context'))
  const panel = within(await screen.findByRole('dialog', { name: 'Add project context' }))
  await user.click(panel.getByRole('checkbox', { name: 'plan.txt' }))
  expect(button('Add to message')).toBeDisabled()
  expect(api.projectFile).not.toHaveBeenCalled()
  expect(await panel.findByRole('alert')).toHaveTextContent(/4|four/i)
  for (const item of files) expect(screen.getByText(item.name)).toBeVisible()
  expect(composer()).toHaveValue('')
  expect(requests).toHaveLength(0)
})
