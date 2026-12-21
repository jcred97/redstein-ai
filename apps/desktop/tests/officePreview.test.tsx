import { fireEvent, render, screen } from '@testing-library/react'
import { strToU8, zipSync } from 'fflate'
import { expect, test } from 'vitest'
import { OfficePreview } from '../src/documents/viewer/OfficePreview'

function word(source: string) {
  return new File([new Uint8Array(zipSync({ 'word/document.xml': strToU8(source) }))], 'brief.docx')
}

test('Word text preserves runs and paragraph breaks without interpreting markup', async () => {
  const file = word('<w:document xmlns:w="urn:word"><w:p><w:r><w:t>First</w:t><w:t> line</w:t></w:r></w:p><w:p><w:t>&lt;img&gt;</w:t></w:p></w:document>')
  render(<OfficePreview file={file} format="docx" />)
  expect((await screen.findByRole('article')).textContent).toBe('First line\n<img>')
  expect(screen.queryByRole('img')).toBeNull()
})

test('workbook switches sheets, preserves empty cells and bounds large sheets', async () => {
  const { default: write } = await import('write-excel-file/node')
  const workbook = await write([
    { sheet: 'First', data: [['Coffee', null, 25.123]] },
    { sheet: 'Second', data: Array.from({ length: 201 }, (_, i) => ['Item ' + i]) },
  ]).toBuffer()
  render(<OfficePreview file={new File([new Uint8Array(workbook)], 'prices.xlsx')} format="xlsx" />)
  expect(await screen.findByRole('table', { name: 'First' })).toHaveTextContent('Coffee')
  expect(screen.getAllByRole('cell').map(cell => cell.textContent)).toEqual(['Coffee', '', '25.123'])
  fireEvent.change(screen.getByRole('combobox'), { target: { value: '1' } })
  expect(screen.getByRole('table', { name: 'Second' })).toHaveTextContent('Item 199')
  expect(screen.queryByText('Item 200')).toBeNull()
  expect(screen.getByText(/first 200 rows/)).toBeVisible()
})

test('rejects oversized compressed XML and malformed Office data', async () => {
  const { rerender } = render(<OfficePreview file={word('a'.repeat(4 * 1024 * 1024 + 1))} format="docx" />)
  expect(await screen.findByRole('alert')).toHaveTextContent('too large')
  rerender(<OfficePreview file={word('<broken>')} format="docx" />)
  expect(await screen.findByRole('alert')).toHaveTextContent('valid, unlocked')
})
