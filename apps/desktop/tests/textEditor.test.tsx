import { fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { TextEditor } from '../src/documents/viewer/TextEditor'

test('a code copy preserves UTF-8 BOM and CRLF and never replaces the input', async ({ onTestFinished }) => {
  const file = new File(['\uFEFFone\r\ntwo'], 'test.js')
  const dirty = vi.fn()
  const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:copy')
  vi.stubGlobal('URL', class extends URL { static createObjectURL = createObjectURL })
  let name = ''
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    name = this.download
  })
  onTestFinished(() => { click.mockRestore() })
  render(<TextEditor file={file} format="code" onDirtyChange={dirty} />)
  const editor = await screen.findByRole('textbox')
  expect(editor).toHaveValue('one\ntwo')
  fireEvent.change(editor, { target: { value: 'one\ntwo\nthree' } })
  expect(dirty).toHaveBeenLastCalledWith(true)
  fireEvent.click(screen.getByText('Save a copy'))
  expect(name).toBe('test - copy.js.txt')
  const data = await new Promise<ArrayBuffer>(resolve => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.readAsArrayBuffer(createObjectURL.mock.calls[0][0])
  })
  expect([...new Uint8Array(data)]).toEqual([...new TextEncoder().encode('\uFEFFone\r\ntwo\r\nthree')])
  fireEvent.change(editor, { target: { value: 'one\ntwo' } })
  expect(dirty).toHaveBeenLastCalledWith(false)
})

test.each([0, 255])('rejects binary or non-UTF-8 byte %i', async byte => {
  const file = new File([new Uint8Array([byte])], 'test.txt')
  render(<TextEditor file={file} format="text" onDirtyChange={vi.fn()} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('UTF-8')
  expect(screen.queryByRole('textbox')).toBeNull()
})

test('Markdown preview has no active links, images or raw HTML', async () => {
  const file = new File(['# Notes\n\n[link](https://example.com) ![alt](https://example.com/i)\n\n<img src="local">'], 'a.md')
  const { container } = render(<TextEditor file={file} format="markdown" onDirtyChange={vi.fn()} />)
  fireEvent.click(await screen.findByText('Preview'))
  expect(screen.getByRole('heading')).toHaveTextContent('Notes')
  expect(container.querySelector('a,img')).toBeNull()
})

test('TSV preview keeps commas inside a tab-separated cell', async () => {
  const file = new File(['red,green,blue\t3'], 'colors.tsv')
  render(<TextEditor file={file} format="csv" onDirtyChange={vi.fn()} />)
  fireEvent.click(await screen.findByText('Preview'))
  expect(screen.getByText('red,green,blue')).toBeVisible()
  expect(screen.getAllByRole('cell')).toHaveLength(2)
})

test('CSV preview uses the edited source, handles quoted cells and limits rows', async () => {
  const file = new File(['a,b'], 'file.csv')
  render(<TextEditor file={file} format="csv" onDirtyChange={vi.fn()} />)
  const editor = await screen.findByRole('textbox')
  const text = '"a,b",=1+1\n' + 'c,d\n'.repeat(201)
  fireEvent.change(editor, { target: { value: text } })
  fireEvent.click(screen.getByText('Preview'))
  expect(screen.getByText('a,b')).toBeVisible()
  expect(screen.getByText('=1+1')).toBeVisible()
  expect(screen.getAllByRole('row')).toHaveLength(200)
  fireEvent.click(screen.getByText('Edit source'))
  expect(screen.getByRole('textbox')).toHaveValue(text)
})
