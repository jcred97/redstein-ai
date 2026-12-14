import { parseAmount } from './format'
import type { ImportSheet } from './importFiles'
import { validScheduleDate } from './sampleSchedules'

export const maxImportRows = 500

export const importFields = [
  { key: 'date', label: 'Date', aliases: ['date', 'expense date', 'transaction date', 'posting date'] },
  { key: 'title', label: 'Description', aliases: ['description', 'title', 'notes', 'particulars'] },
  { key: 'amount', label: 'Amount (PHP)', aliases: ['amount', 'expense amount', 'amount php', 'debit'] },
  { key: 'merchant', label: 'Merchant (optional)', aliases: ['merchant', 'merchant name', 'payee', 'vendor'] },
] as const

type Fields = Record<typeof importFields[number]['key'], string>
export type DateOrder = '' | 'mdy' | 'dmy'
export type ImportedExpense = { title: string; date: string; amountCentavos: number; merchant: string }

export function guessColumns(headers: string[]): Fields {
  const names = headers.map(header => header.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())
  const columns = { title: '', date: '', amount: '', merchant: '' }
  for (const { key, aliases } of importFields) {
    const index = aliases.map(alias => names.indexOf(alias)).find(index => index >= 0)
    if (index !== undefined) columns[key] = String(index)
  }
  if (!columns.title) {
    columns.title = columns.merchant
    columns.merchant = ''
  }
  return columns
}

export function normalizeRow(values: Fields, order: DateOrder): ImportedExpense {
  const title = values.title.trim()
  const merchant = values.merchant.trim()
  if (!title || title.length > 100 || title.includes('\0')) throw new TypeError('Enter a description of 1 to 100 characters.')
  if (merchant.length > 100 || merchant.includes('\0')) throw new TypeError('Enter a valid merchant of up to 100 characters.')

  let date = values.date.trim()
  const numeric = /^(\d{1,2})([/-])(\d{1,2})\2(\d{4})$/.exec(date)
  if (numeric) {
    const [, first, , second, year] = numeric
    if (!order && Number(first) <= 12 && Number(second) <= 12 && Number(first) !== Number(second)) {
      throw new TypeError('Choose the date order for this file.')
    }
    const dayFirst = order ? order === 'dmy' : Number(first) > 12
    const [day, month] = dayFirst ? [first, second] : [second, first]
    date = year + '-' + month.padStart(2, '0') + '-' + day.padStart(2, '0')
  }
  if (!validScheduleDate(date)) throw new TypeError('Enter a valid expense date.')

  const pesos = values.amount.trim().replace(/^(?:₱|PHP\b)\s*/i, '')
  if (!/^(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d{1,2})?$/.test(pesos)) {
    throw new TypeError('Enter a positive PHP amount with at most two decimal places.')
  }
  const amountCentavos = parseAmount(pesos.replaceAll(',', ''))
  if (typeof amountCentavos === 'string') throw new TypeError(amountCentavos)
  return { title, merchant, date, amountCentavos }
}

function matchKey(row: ImportedExpense, merchant = row.merchant) {
  return JSON.stringify([row.title.trim().toLowerCase(), row.date, row.amountCentavos, merchant.trim().toLowerCase()])
}

export function previewRows(sheet: ImportSheet, columns: Fields, order: DateOrder, existing: ImportedExpense[]) {
  const saved = new Set(existing.flatMap(row => [matchKey(row), matchKey(row, '')]))
  const seen = new Set<string>()
  const repeated = new Set<string>()
  const selected = new Set<number>()
  const rows = sheet.rows.slice(1).map(({ cells, rowNumber, sourcePage }) => {
    const cell = (index: string) => index === '' ? '' : cells[Number(index)] ?? ''
    const values = { date: cell(columns.date), title: cell(columns.title), amount: cell(columns.amount), merchant: cell(columns.merchant) }
    try {
      const expense = normalizeRow(values, order)
      const key = matchKey(expense)
      if (seen.has(key)) repeated.add(key)
      else if (!saved.has(key)) selected.add(rowNumber)
      seen.add(key)
      return { rowNumber, sourcePage, values, expense, key }
    } catch (error) {
      return { rowNumber, sourcePage, values, error: error instanceof Error ? error.message : 'Invalid expense.' }
    }
  })
  return { rows, selected, repeated, saved }
}
