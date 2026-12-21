import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { MediaPreview } from '../src/documents/viewer/MediaPreview'

const getDocument = vi.hoisted(() => vi.fn())
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  PDFWorker: { create: () => ({ destroy: vi.fn() }) }, getDocument,
}))

test('local images fit the preview and release their object URL on close', async () => {
  const revoke = vi.fn()
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = () => 'blob:picture'
    static revokeObjectURL = revoke
  })
  const file = new File(['image'], 'garden.png')
  const view = render(<MediaPreview file={file} format="image" />)
  const img = await screen.findByRole('img', { name: file.name })
  expect(img).toHaveAttribute('src', 'blob:picture')
  fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
  expect(img.parentElement).toHaveStyle({ width: '125%' })
  fireEvent.error(img)
  expect(screen.getByRole('alert')).toHaveTextContent('Could not display')
  view.unmount()
  expect(revoke).toHaveBeenCalledWith('blob:picture')
})

function openPdf(promise: Promise<unknown>) {
  const terminate = vi.fn()
  vi.stubGlobal('Worker', class { terminate = terminate })
  const file = new File(['example'], 'notes.pdf')
  file.arrayBuffer = async () => new ArrayBuffer(10)
  const destroy = vi.fn(async () => {})
  getDocument.mockImplementationOnce(() => ({ promise, destroy }))
  return { ...render(<MediaPreview file={file} format="pdf" />), destroy, terminate }
}

test('PDF preview renders one page at a time and releases the worker', async () => {
  const source = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 1000 * scale, height: 2000 * scale }),
    render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
    cleanup: vi.fn(),
  }
  const getPage = vi.fn(async () => source)
  const { unmount, destroy, terminate } = openPdf(Promise.resolve({ numPages: 2, getPage }))
  const first = await screen.findByRole('img', { name: 'PDF page 1' })
  expect(first).toHaveAttribute('width', '2000')
  expect(screen.getByRole('button', { name: 'Previous page' })).toBeDisabled()
  const next = screen.getByRole('button', { name: 'Next page' })
  fireEvent.click(next)
  await screen.findByRole('img', { name: 'PDF page 2' })
  expect(next).toBeDisabled()
  expect(getPage).toHaveBeenLastCalledWith(2)
  expect(source.cleanup).toHaveBeenCalledTimes(2)
  unmount()
  await waitFor(() => expect(terminate).toHaveBeenCalledOnce())
  expect(destroy).toHaveBeenCalledOnce()
})

test('PDF errors give a local recovery option', async () => {
  openPdf(Promise.resolve({ numPages: 1, getPage: async () => { throw new Error() } }))
  expect(await screen.findByRole('alert')).toHaveTextContent('Could not render this page')
})
