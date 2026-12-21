import { fireEvent, screen, waitFor } from '@testing-library/react'
import { expect, test } from 'vitest'
import { checkFile } from '../src/documents/viewer/fileTypes'
import { setupDesktop } from './desktop'

const button = (name: string) => screen.getByRole('button', { name })
const picker = () => screen.getByLabelText('Choose local file')

test('My desk keeps edits across navigation and asks before replacing or closing the file', async () => {
  const { user, requests, planRequests, bridge } = setupDesktop()
  await user.click(button('My desk'))
  const original = new File(['# Notes'], 'Notes.MD')
  await user.upload(picker(), original)
  const editor = await screen.findByRole('textbox', { name: 'File content' })
  await user.type(editor, ' here')
  const unload = new Event('beforeunload', { cancelable: true })
  window.dispatchEvent(unload)
  expect(unload.defaultPrevented).toBe(true)
  await user.click(button('Ask Redstein'))
  expect(editor).not.toBeVisible()
  await user.click(button('My desk'))
  expect(editor).toHaveValue('# Notes here')
  await user.click(button('Close file'))
  await user.click(button('Keep editing'))
  expect(editor).toHaveValue('# Notes here')
  fireEvent.drop(screen.getByRole('main', { name: 'My desk' }), {
    dataTransfer: { files: [new File(['no'], 'run.exe')] },
  })
  expect(screen.getByRole('alert')).toHaveTextContent('Unsupported')
  expect(editor).toHaveValue('# Notes here')
  await user.upload(picker(), original)
  await user.click(button('Discard edits'))
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'File content' })).toHaveValue('# Notes'))
  await user.click(button('Close file'))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(requests).toHaveLength(0)
  expect(planRequests).toHaveLength(0)
  expect(bridge.desktopChats.save).not.toHaveBeenCalled()
})

test('dropped Office files are read-only and a bad file can be closed', async () => {
  const { user } = setupDesktop()
  await user.click(button('My desk'))
  fireEvent.drop(screen.getByRole('main', { name: 'My desk' }), {
    dataTransfer: { files: [new File(['invalid'], 'notes.docx')] },
  })
  expect(screen.getByText('Read-only')).toBeVisible()
  expect(await screen.findByRole('alert')).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Save a copy' })).toBeNull()
  await user.click(button('Close file'))
  expect(screen.queryByRole('alert')).toBeNull()
})

test.each([
  ['main.TSX', 'code', 2], ['notes.txt', 'text', 2], ['README.md', 'markdown', 2],
  ['data.csv', 'csv', 2], ['data.tsv', 'csv', 2], ['report.Docx', 'docx', 10],
  ['data.xlsx', 'xlsx', 10], ['scan.PDF', 'pdf', 25], ['photo.jpeg', 'image', 25],
] as const)('routes %s and rejects oversized files before reading', (name, format, limit) => {
  const size = limit * 1024 * 1024
  expect(checkFile({ name, size } as File)).toMatchObject({ format })
  expect(checkFile({ name, size: size + 1 } as File)).toHaveProperty('error')
})
