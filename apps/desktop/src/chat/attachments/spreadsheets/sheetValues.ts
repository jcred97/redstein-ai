import type { Cell, Sheet } from './types'

const maxRows = 10_000
export const maxColumns = 256
export const maxCells = 100_000
export const tooLarge = 'Choose a smaller spreadsheet. Use up to 10,000 rows and 256 columns per sheet and 100,000 cells in all.'
export class SheetProblem extends Error {}

export function checkSize(rows: number, columns: number, cellsLeft = maxCells) {
  if (rows > maxRows || columns > maxColumns || rows * columns > cellsLeft) throw new SheetProblem(tooLarge)
}

export function textCell(value: string): Cell {
  if (value.length > 32_767) return { kind: 'unsupported' }
  return value.trim() ? { kind: 'text', value } : { kind: 'blank' }
}

export function literal(value: string, csv = false): Cell {
  if (!csv && !value.trim()) return { kind: 'blank' }
  if (csv && /^\s*=/.test(value)) return { kind: 'uncached' }
  if (value.length <= 100 && /^[+-]?\d+(?:\.\d+)?$/.test(value) && !(csv && /^[+-]?0\d/.test(value))) {
    return { kind: 'number', value }
  }
  return csv ? textCell(value) : { kind: 'unsupported' }
}

export function sheet(name: string, rows: number, columns: number, get: Sheet['cell']): Sheet {
  return {
    name, rows, columns,
    cell(row, column) {
      if (!Number.isInteger(row) || row < 1 || row > rows ||
          !Number.isInteger(column) || column < 1 || column > columns) return { kind: 'unsupported' }
      return get(row, column)
    },
  }
}
