import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import type { SheetPreview } from '../src/bridge/attachments'
import { SpreadsheetDialog } from '../src/chat/attachments/spreadsheets/SpreadsheetDialog'
import type { Cell, Sheet } from '../src/chat/attachments/spreadsheets/types'

const button = (name: string) => screen.getByRole('button', { name })
const range = () => screen.getByRole('textbox', { name: 'Range' })
const choose = (value: string) => fireEvent.change(range(), { target: { value } })
const file = { name: 'book.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 4027 }
const data: Cell[][] = [
  [{ kind: 'text', value: 'Item' }, { kind: 'text', value: 'Price' }, { kind: 'hidden' }],
  [{ kind: 'text', value: 'A' }, { kind: 'number', value: '15.25' }, { kind: 'formula' }],
  [{ kind: 'blank' }, { kind: 'number', value: '4.75' }, { kind: 'uncached' }],
  [{ kind: 'blank' }, { kind: 'blank' }, { kind: 'unsupported' }],
]

function setup(sheet: Sheet = { name: 'Budget', rows: 4, columns: 3, cell: (r, c) => data[r - 1][c - 1] }) {
  const preview = vi.fn().mockResolvedValue({ text: 'Checked', total: '20.00' })
  vi.stubGlobal('previewLocalSheet', preview)
  const onSelect = vi.fn()
  const onCancel = vi.fn()
  const workbook = { sheets: [sheet, { ...sheet, name: 'Other' }], hiddenSheets: 1 }
  render(<SpreadsheetDialog file={file} workbook={workbook} onSelect={onSelect} onCancel={onCancel} />)
  return { preview, onSelect, onCancel }
}

test('shows the exact local total and attaches only after confirmation', async () => {
  const { preview, onSelect } = setup()
  expect(range()).toHaveValue('')
  expect(button('Attach range')).toBeDisabled()
  expect(preview).not.toHaveBeenCalled()
  expect(screen.getByText('1 hidden sheet excluded.')).toBeVisible()
  choose(' b2 : b3 ')
  const selection = { sheet: 'Budget', range: 'B2:B3', rows: [[{ number: '15.25' }], [{ number: '4.75' }]] }
  expect(await screen.findByText('20.00')).toBeVisible()
  expect(screen.getByRole('status')).toHaveTextContent('Budget!B2:B3')
  expect(preview).toHaveBeenCalledExactlyOnceWith({ ...file, selection })
  expect(onSelect).not.toHaveBeenCalled()
  fireEvent.click(button('Attach range'))
  expect(onSelect).toHaveBeenCalledExactlyOnceWith(selection, { text: 'Checked', total: '20.00' })
})

test('clicking opposite corners preserves literal text and blanks without claiming a total', async () => {
  const { preview, onSelect } = setup()
  preview.mockResolvedValue({ text: 'Values only' })
  fireEvent.click(button('B3 4.75'))
  fireEvent.click(button('A2 A'))
  expect(await screen.findByText(/Values only/)).toBeVisible()
  expect(button('A3 Blank')).toHaveAttribute('aria-pressed', 'true')
  fireEvent.click(button('Attach range'))
  expect(onSelect.mock.calls[0][0]).toEqual({
    sheet: 'Budget', range: 'A2:B3', rows: [['A', { number: '15.25' }], [null, { number: '4.75' }]],
  })
})

test('blocks hidden cells, formula results and incomplete ranges before preview', () => {
  const { preview } = setup()
  for (const [value, reason] of [
    ['A1:C2', 'C1 is hidden'], ['B2:C2', 'saved result may be stale'], ['C3', 'no saved result'],
    ['C4', 'cannot be read'], ['B2:', 'Enter a cell'], ['B1:B5', 'inside A1:C4'],
    ['A3:A4', 'one visible value'],
  ]) {
    choose(value)
    expect(screen.getByRole('alert')).toHaveTextContent(reason)
    expect(button('Attach range')).toBeDisabled()
  }
  expect(preview).not.toHaveBeenCalled()
})

test('blocks oversized shared cell values before copying the range to Electron', () => {
  const repeated = 'x'.repeat(25_001)
  const { preview } = setup({ name: 'Large', rows: 4, columns: 1, cell: () => ({ kind: 'text', value: repeated }) })
  choose('A1:A4')
  expect(screen.getByRole('alert')).toHaveTextContent('100,000 characters')
  expect(button('Attach range')).toBeDisabled()
  expect(preview).not.toHaveBeenCalled()
})

test('clears failed or outstanding previews when the sheet or selection changes', async () => {
  const { preview, onSelect, onCancel } = setup()
  let finish!: (reply: SheetPreview) => void
  preview.mockReturnValueOnce(new Promise<SheetPreview>(resolve => { finish = resolve }))
  choose('B2')
  fireEvent.change(screen.getByRole('combobox', { name: 'Sheet' }), { target: { value: '1' } })
  expect(range()).toHaveValue('')
  preview.mockResolvedValueOnce({ error: 'Choose fewer cells.' })
  choose('A2:B3')
  expect(await screen.findByRole('alert')).toHaveTextContent('Choose fewer cells.')
  expect(button('Attach range')).toBeDisabled()
  choose('B2:B3')
  expect(await screen.findByText('20.00')).toBeVisible()
  await act(async () => finish({ text: 'stale', total: '999' }))
  expect(screen.getByRole('status')).toHaveTextContent('Other!B2:B3')
  expect(screen.queryByText('999')).toBeNull()
  fireEvent.click(button('Cancel'))
  expect(onCancel).toHaveBeenCalledOnce()
  expect(onSelect).not.toHaveBeenCalled()
})

test('pages a large sheet and selects distant addresses without clipping the range', async () => {
  const cell = vi.fn(() => ({ kind: 'number' as const, value: '0' }))
  const { preview } = setup({ name: 'Ledger', rows: 10_000, columns: 256, cell })
  expect(cell.mock.calls.length).toBeLessThan(500)
  fireEvent.click(button('Next rows'))
  fireEvent.click(button('Next columns'))
  expect(button('I26 0')).toBeEnabled()
  choose('A1:A2001')
  expect(screen.getByRole('alert')).toHaveTextContent('2,000 cells')
  expect(preview).not.toHaveBeenCalled()
  preview.mockResolvedValue({ text: 'OK', total: '0' })
  choose('IV10000')
  expect(button('IV10000 0')).toHaveAttribute('aria-pressed', 'true')
  expect(await screen.findByText('Ledger!IV10000:IV10000')).toBeVisible()
  expect(preview).toHaveBeenCalledExactlyOnceWith({
    ...file, selection: { sheet: 'Ledger', range: 'IV10000:IV10000', rows: [[{ number: '0' }]] },
  })
})
