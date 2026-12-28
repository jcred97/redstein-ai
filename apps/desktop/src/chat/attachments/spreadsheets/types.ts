export type Cell =
  | { kind: 'text' | 'number'; value: string }
  | { kind: 'blank' | 'hidden' | 'formula' | 'uncached' | 'unsupported' }

export type Sheet = {
  name: string
  rows: number
  columns: number
  cell: (row: number, column: number) => Cell
}

export type Workbook = { sheets: Sheet[]; hiddenSheets: number }
