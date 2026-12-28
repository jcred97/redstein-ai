import Papa from 'papaparse'
import { CompoundOfficeFile, OfficeLimit } from '../../../shared/officeArchive'
import { readXlsx } from './readXlsx'
import { checkSize, literal, sheet, SheetProblem } from './sheetValues'
import type { Cell, Workbook } from './types'

async function readCsv(file: File, signal?: AbortSignal): Promise<Workbook> {
  const data = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
  signal?.throwIfAborted()
  const source = new TextDecoder('utf-8', { fatal: true }).decode(data)
  if (source.includes('\0')) throw new Error()
  const rows: Cell[][] = []
  let columns = 0
  Papa.parse<string[]>(source.replace(/(?:\r\n?|\n)$/, ''), {
    delimiter: ',',
    step({ data: values, errors }) {
      if (errors.length) throw new SheetProblem('Check the quotes in the CSV and choose the corrected file.')
      columns = Math.max(columns, values.length)
      checkSize(rows.length + 1, columns)
      rows.push(values.map(value => literal(value, true)))
    },
  })
  if (!rows.some(row => row.some(cell => cell.kind !== 'blank'))) throw new SheetProblem('The CSV contains no values.')
  return {
    hiddenSheets: 0,
    sheets: [sheet('CSV', rows.length, columns, (r, c) => rows[r - 1][c - 1] ?? { kind: 'blank' })],
  }
}

export async function readWorkbook(file: File, signal?: AbortSignal): Promise<Workbook> {
  signal?.throwIfAborted()
  if (file.size > 10 * 1024 * 1024) throw new SheetProblem('Choose a spreadsheet of 10 MiB or less.')
  const csv = /\.csv$/i.test(file.name)
  if (!csv && !/\.xlsx$/i.test(file.name)) throw new SheetProblem('Choose a CSV or XLSX file.')
  try {
    return csv ? await readCsv(file, signal) : await readXlsx(file, signal)
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof SheetProblem) throw error
    if (error instanceof OfficeLimit) throw new SheetProblem('The unpacked workbook is too large. Export a smaller copy.')
    if (error instanceof CompoundOfficeFile) throw new SheetProblem('Save an unlocked XLSX copy of this workbook.')
    throw new SheetProblem(csv ? 'Save the file as a valid UTF-8 CSV and try again.'
      : 'Could not read the complete workbook. Choose a valid, unlocked XLSX file or export the visible data as CSV.')
  }
}
