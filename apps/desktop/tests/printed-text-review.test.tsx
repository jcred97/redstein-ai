import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, expect, test, vi } from 'vitest'
import type { DraftAttachment, LocalImageDraft } from '../src/bridge/attachments'
import { DraftFiles } from '../src/chat/attachments/Attachments'
import { changeImageMode } from '../src/chat/attachments/images/imageModes'
import { readPrintedText } from '../src/chat/attachments/images/readPrintedText'

vi.mock('../src/chat/attachments/images/readPrintedText', () => ({ readPrintedText: vi.fn() }))
const scan = vi.mocked(readPrintedText)
beforeEach(() => { scan.mockReset() })

function picture(name = 'label.png'): LocalImageDraft {
  return { name, mime: 'image/png', size: 3, image: new Blob(['png'], { type: 'image/png' }), width: 85, height: 64 }
}

const button = (name: string) => screen.getByRole('button', { name })
const editor = () => screen.getByRole('textbox', { name: 'Printed text' })

function setup(files: DraftAttachment[] = [picture()]) {
  const changed = vi.fn()
  const send = vi.fn()
  const drop = vi.fn()
  function Draft() {
    const [draft, setDraft] = useState(files)
    return <form onSubmit={event => { event.preventDefault(); send() }} onDrop={drop}>
      <DraftFiles files={draft} disabled={false} onRemove={vi.fn()} onImageMode={(file, text) => {
        try {
          const next = changeImageMode(draft, file, text)
          changed(file.name, text)
          setDraft(next)
        } catch (error) {
          return (error as Error).message
        }
      }} />
    </form>
  }
  const view = render(<Draft />)
  fireEvent.click(button('Preview label.png'))
  return { user: userEvent.setup(), changed, drop, send, ...view }
}

test('review, correct and explicitly approve English text for just the chosen image', async () => {
  const file = picture()
  const { user, changed, send, drop } = setup([file, picture('map.png')])
  scan.mockResolvedValue('APX 74Z')
  expect(button('Understand image')).toHaveAttribute('aria-pressed', 'true')
  expect(scan).not.toHaveBeenCalled()
  await user.click(button('Read printed text'))
  expect(await screen.findByDisplayValue('APX 74Z')).toBeVisible()
  expect(scan).toHaveBeenCalledExactlyOnceWith(file, expect.any(AbortSignal))
  expect(changed).toHaveBeenCalledExactlyOnceWith('label.png', null)
  expect(button('Preview label.png')).toHaveAccessibleDescription('Review needed')
  expect(button('Preview map.png')).not.toHaveAttribute('aria-description')
  await user.clear(editor())
  expect(button('Use text')).toBeDisabled()
  await user.type(editor(), 'APX{Enter}742')
  expect(send).not.toHaveBeenCalled()
  fireEvent.drop(editor(), { dataTransfer: { files: [new File(['a'], 'new.txt')] } })
  expect(drop).not.toHaveBeenCalled()
  await user.click(button('Use text'))
  expect(changed).toHaveBeenLastCalledWith('label.png', 'APX\n742')
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('Text only')).toBeVisible()

  await user.click(button('Preview label.png'))
  await user.type(editor(), 'unsaved')
  await user.click(button('Close preview'))
  await user.click(button('Preview label.png'))
  expect(editor()).toHaveValue('APX\n742')
  expect(scan).toHaveBeenCalledOnce()
  await user.type(editor(), 'B')
  await user.click(button('Use text'))
  expect(changed).toHaveBeenLastCalledWith('label.png', 'APX\n742B')
  await user.click(button('Preview label.png'))
  await user.click(button('Understand image'))
  expect(changed).toHaveBeenLastCalledWith('label.png', undefined)
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.queryByText('Text only')).toBeNull()
})

test('a possible shape is flagged and can be checked against an enlarged source before approval', async () => {
  const { user, changed } = setup()
  scan.mockResolvedValue('A')
  await user.click(button('Read printed text'))
  expect(await screen.findByText(/mistake a shape/)).toBeVisible()
  await user.click(button('Enlarge image'))
  expect(button('Fit image')).toBeVisible()
  expect(editor()).toHaveValue('A')
  expect(changed).toHaveBeenCalledExactlyOnceWith('label.png', null)
  await user.click(button('Fit image'))
  await user.click(button('Use text'))
  expect(changed).toHaveBeenLastCalledWith('label.png', 'A')
})

test('cancelling, retrying and dismissing an unapproved review never selects image sending', async () => {
  const { user, changed } = setup()
  let finish!: (text: string) => void
  scan.mockReturnValueOnce(new Promise(resolve => { finish = resolve })).mockResolvedValueOnce('Latest')
  await user.click(button('Read printed text'))
  await waitFor(() => expect(scan).toHaveBeenCalledOnce())
  await user.click(button('Cancel scanning'))
  expect(scan.mock.calls[0][1].aborted).toBe(true)
  await user.click(button('Try again'))
  await screen.findByDisplayValue('Latest')
  await act(async () => finish('Late result'))
  expect(editor()).toHaveValue('Latest')
  await user.click(button('Close preview'))
  expect(screen.getByText('Review needed')).toBeVisible()
  await user.click(button('Preview label.png'))
  expect(button('Read printed text')).toHaveAttribute('aria-pressed', 'true')
  expect(button('Try again')).toBeEnabled()
  expect(changed).toHaveBeenCalledExactlyOnceWith('label.png', null)
})

test('failed scans and oversized corrections allow retry and editing inside the preview', async () => {
  const { user, changed } = setup([picture(), { name: 'note.txt', mime: 'text/plain', size: 1, data: btoa('X') }])
  scan.mockRejectedValueOnce(new Error('No readable printed text found.')).mockResolvedValueOnce('Label')
  await user.click(button('Read printed text'))
  expect(await screen.findByRole('alert')).toHaveTextContent('No readable printed text')
  expect(screen.queryByRole('textbox')).toBeNull()
  await user.click(button('Try again'))
  await screen.findByDisplayValue('Label')
  fireEvent.change(editor(), { target: { value: 'a'.repeat(100_000) } })
  await user.click(button('Use text'))
  expect(screen.getByRole('alert')).toHaveTextContent('100,000')
  expect(changed).toHaveBeenCalledExactlyOnceWith('label.png', null)
  fireEvent.change(editor(), { target: { value: 'Fixed' } })
  await user.click(button('Use text'))
  expect(changed).toHaveBeenLastCalledWith('label.png', 'Fixed')
})

test.each(['close', 'unmount', 'switch'])('%s aborts scanning and cannot write a late result', async action => {
  const { user, changed, unmount } = setup()
  let finish!: (text: string) => void
  scan.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  await user.click(button('Read printed text'))
  await waitFor(() => expect(scan).toHaveBeenCalledOnce())
  if (action === 'close') fireEvent(screen.getByRole('dialog'), new Event('cancel'))
  if (action === 'unmount') unmount()
  if (action === 'switch') await user.click(button('Understand image'))
  expect(scan.mock.calls[0][1].aborted).toBe(true)
  await act(async () => finish('Stale'))
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(changed).toHaveBeenLastCalledWith('label.png', action === 'switch' ? undefined : null)
})

test('read-only and API previews never offer the local OCR controls', () => {
  const files = [picture(), { name: 'api.png', mime: 'image/png', size: 3, data: btoa('png') }]
  const props = { files, disabled: false, onRemove: vi.fn() }
  const { rerender } = render(<DraftFiles {...props} />)
  fireEvent.click(button('Preview label.png'))
  expect(screen.queryByText('Read printed text')).toBeNull()
  fireEvent.click(button('Close preview'))
  rerender(<DraftFiles {...props} onImageMode={vi.fn()} />)
  fireEvent.click(button('Preview api.png'))
  expect(screen.queryByText('Read printed text')).toBeNull()
  expect(scan).not.toHaveBeenCalled()
})
