import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ImageCanvas } from '../src/canvas/ImageCanvas'
import { setupDesktop } from './desktop'

const question = 'Can you draw a pixel alien with square emoji?'
const reply = 'A pixel alien 👾\n\n⬛🟩🟩⬛\n🟩⬛⬛🟩\n⬛🟩🟩⬛'
const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
const button = (name: string) => screen.getByRole('button', { name })
const picture = () => screen.queryByRole('img', { name: 'Pixel art' })

beforeEach(() => {
  const context = { fillRect: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn() }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
})

afterEach(() => { vi.restoreAllMocks() })

test.each([512, 1024])('a saved %i px image keeps its native dimensions through zoom and download', async size => {
  const user = userEvent.setup()
  vi.stubGlobal('localImages', { read: async () => ({ image: btoa('image data') }) })
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = vi.fn(() => 'blob:test')
    static revokeObjectURL = vi.fn()
  })
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  render(<ImageCanvas chatId="chat" imageTurn="turn" title="Image" onClose={vi.fn()} onDirtyChange={vi.fn()} />)
  const photo = await screen.findByAltText('')
  expect(screen.queryByText(/× .* px · PNG/)).toBeNull()
  Object.defineProperty(photo, 'naturalWidth', { value: size })
  fireEvent.load(photo)
  const canvas = screen.getByRole('img', { name: 'Generated image' }) as HTMLCanvasElement
  expect(canvas.getContext('2d')?.drawImage).toHaveBeenCalledWith(photo, 0, 0, size, size)
  expect(screen.getByText(`${size} × ${size} px · PNG`)).toBeVisible()
  await user.selectOptions(screen.getByLabelText('Image zoom'), '50')
  expect(canvas).toMatchObject({ width: size, height: size })
  vi.spyOn(canvas, 'toBlob').mockImplementation(callback => callback(new Blob(['png'], { type: 'image/png' })))
  await user.click(button('Download PNG'))
  expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/png')
  expect(download).toHaveBeenCalledOnce()
})

test('a completed image reply opens Canvas and can be copied and downloaded as a PNG', async () => {
  const { user, requests, finish, bridge } = setupDesktop()
  const png = new Blob(['pixel data'], { type: 'image/png' })
  vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(png))
  vi.stubGlobal('ClipboardItem', class {
    constructor(readonly data: Record<string, Blob | Promise<Blob>>) {}
    async getType(type: string) { return this.data[type] }
  })
  const write = vi.spyOn(navigator.clipboard, 'write').mockResolvedValue(undefined)
  const createURL = vi.fn().mockReturnValue('blob:alien')
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createURL
    static revokeObjectURL = vi.fn()
  })
  const download = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

  await user.type(composer(), question + '{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  expect(picture()).toBeNull()
  await act(async () => finish(0, reply))
  await waitFor(() => expect(picture()).toBeVisible())
  await user.click(button('Copy image'))
  await waitFor(() => expect(write).toHaveBeenCalledTimes(1))
  const [item] = write.mock.calls[0][0]
  expect(item).toBeInstanceOf(ClipboardItem)
  expect(await item.getType('image/png')).toBe(png)
  const canvas = picture() as HTMLCanvasElement
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 300))
  await user.click(button('Erase'))
  await user.pointer({ target: canvas, coords: { clientX: 150, clientY: 50 }, keys: '[MouseLeft]' })
  expect(canvas.getContext('2d')?.clearRect).toHaveBeenCalledWith(256, 0, 256, 256)
  await user.click(button('Close canvas'))
  await user.click(button('Keep editing'))
  await user.click(button('Undo'))
  await user.selectOptions(screen.getByLabelText('Resize image'), '2')
  expect(canvas.width).toBe(2048)
  await user.click(button('Download PNG'))
  await waitFor(() => expect(download).toHaveBeenCalledTimes(1))
  expect(createURL).toHaveBeenCalledWith(png)
  expect(download.mock.contexts[0]).toMatchObject({ href: 'blob:alien', download: expect.stringMatching(/\.png$/i) })
  await user.click(button('Close canvas'))
  await user.click(button('Discard edits'))
  expect(picture()).toBeNull()
  expect(requests).toHaveLength(1)
  expect(bridge.desktopChats.createCanvasDocument).not.toHaveBeenCalled()
})

test('a saved image reply opens on demand without another model request', async () => {
  const { user, chats, remount, requests, planRequests } = setupDesktop()
  chats.set('alien', {
    id: 'alien', title: 'Pixel alien',
    exchanges: [{ id: 'first', question, reply, model: 'gpt-6.2-sol' }],
  })
  remount()
  await user.click(await screen.findByRole('button', { name: 'Pixel alien' }))
  const open = await screen.findByRole('button', { name: 'Open image in Canvas' })
  expect(picture()).toBeNull()
  await user.click(open)
  expect(picture()).toBeVisible()
  await user.click(button('Close canvas'))
  expect(picture()).toBeNull()
  expect(requests).toHaveLength(0)
  expect(planRequests).toHaveLength(0)
})

test('an image reply leaves unsaved Canvas text intact', async () => {
  const { user, requests, finish } = setupDesktop()
  await user.type(composer(), 'Open a canvas{Enter}')
  const editor = () => screen.getByRole('textbox', { name: 'Document content' })
  await user.type(editor(), 'Keep my edits')
  await user.type(composer(), question + '{Enter}')
  await waitFor(() => expect(requests).toHaveLength(1))
  await act(async () => finish(0, reply))
  await screen.findByText(/A pixel alien/)
  expect(editor()).toHaveValue('Keep my edits')
  expect(picture()).toBeNull()
})
