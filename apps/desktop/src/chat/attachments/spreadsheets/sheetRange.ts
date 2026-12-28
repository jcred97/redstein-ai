import type { SheetSelection } from '../../../bridge/attachments'
import type { Sheet } from './types'

export type Bounds = { top: number; left: number; bottom: number; right: number }

export function columnLabel(column: number) {
  let name = ''
  while (column > 0) {
    column--
    name = String.fromCharCode(65 + column % 26) + name
    column = Math.floor(column / 26)
  }
  return name
}

export function point(value: string) {
  const address = /^([A-Z]{1,3})([1-9]\d{0,6})$/.exec(value)
  if (!address) return
  let column = 0
  for (const letter of address[1]) column = column * 26 + letter.charCodeAt(0) - 64
  return { row: Number(address[2]), column }
}

const unavailable = {
  hidden: 'is hidden. Select visible cells only.',
  formula: 'contains a formula. Its saved result may be stale. Select the original values instead.',
  uncached: 'contains a formula with no saved result. Select the original values instead.',
  unsupported: 'cannot be read reliably. Select plain text or numbers instead.',
}

type Review = { selection?: SheetSelection; bounds?: Bounds; error?: string }

export function reviewRange(sheet: Sheet, input: string): Review {
  if (!input.trim()) return {}
  const parts = input.toUpperCase().split(':').map(part => point(part.trim()))
  const start = parts[0]
  const end = parts[parts.length - 1]
  if (parts.length > 2 || !start || !end) {
    return { error: 'Enter a cell or a range such as B2:B25.' }
  }
  const top = Math.min(start.row, end.row)
  const bottom = Math.max(start.row, end.row)
  const left = Math.min(start.column, end.column)
  const right = Math.max(start.column, end.column)
  if (bottom > sheet.rows || right > sheet.columns) {
    return { error: 'Choose cells inside A1:' + columnLabel(sheet.columns) + sheet.rows + '.' }
  }
  const bounds = { top, left, bottom, right }
  if ((bottom - top + 1) * (right - left + 1) > 2_000) {
    return { bounds, error: 'Select up to 2,000 cells at a time.' }
  }

  const rows: SheetSelection['rows'] = []
  let characters = 0
  for (let row = top; row <= bottom; row++) {
    const values: SheetSelection['rows'][number] = []
    for (let column = left; column <= right; column++) {
      const cell = sheet.cell(row, column)
      if ('value' in cell) {
        for (const _ of cell.value) {
          if (++characters > 100_000) return { bounds, error: 'Choose a smaller range with up to 100,000 characters.' }
        }
      }
      if (cell.kind === 'number') values.push({ number: cell.value })
      else if (cell.kind === 'text') values.push(cell.value)
      else if (cell.kind === 'blank') values.push(null)
      else return { bounds, error: columnLabel(column) + row + ' ' + unavailable[cell.kind] }
    }
    rows.push(values)
  }

  if (!characters) return { bounds, error: 'Select a range with at least one visible value.' }
  const range = columnLabel(left) + top + ':' + columnLabel(right) + bottom
  return { bounds, selection: { sheet: sheet.name, range, rows } }
}
