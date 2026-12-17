import type { ImportSheet } from './importSheet'
import { maxImportRows } from '../expenseImport'

type Piece = { text: string; x: number; y: number; width: number; height: number }
export type StatementPage = { pageNumber: number; items: Piece[] }
type Columns = { date: number; description: number; debit: number; credits: number[]; boundaries: number[] }

const headings = {
  date: /^(?:(?:posting|post|transaction|trans|txn|value) )?date$/,
  description: /^(?:description|details|transaction (?:description|details)|particulars|merchant(?: name)?)$/,
  debit: /^(?:debits?|withdrawals?|purchases?)(?: amount)?$/,
  credit: /^(?:credits?|deposits?)(?: amount)?$/,
  other: /^(?:(?:available |running )?balance|reference(?: no| number)?|(?:check|cheque) number|amount|currency|type)$/,
}
const currencies = new Set(Intl.supportedValuesOf('currency').map(code => code.toLowerCase()))
const summary = /^(?:subtotals?|(?:grand )?totals?(?: (?:debits?|credits?|deposits?|withdrawals?|purchases?))?|(?:opening|closing|beginning|ending|new|previous|available|current|running) balance|balance (?:(?:brought|carried) )?forward)$/i
const amount = /^(?:(?:[₱$€£¥]|PHP)\s*)?[-+−(]?\s*\d[\d,.]*\s*(?:\)|CR|DR)?$/i

function lines(items: Piece[]) {
  const result: Piece[][] = []
  for (const piece of [...items].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = result.at(-1)
    if (line && piece.y - line[0].y <= Math.min(4, Math.max(1.5, piece.height * 0.3))) line.push(piece)
    else result.push([piece])
  }
  return result.map(line => line.sort((a, b) => a.x - b.x))
}

function combine(pieces: Piece[]) {
  let text = ''
  let right = Infinity
  for (const piece of pieces) {
    if (piece.x - right > Math.max(1, piece.height * 0.13) && !/\s$/.test(text) && !/^\s/.test(piece.text)) text += ' '
    text += piece.text
    right = piece.x + piece.width
  }
  return text.trim()
}

function layout(line: Piece[]): Columns | undefined {
  if (!line.some(piece => /debit|purchase|withdrawal/i.test(piece.text))) return
  const columns: { kind: string; start: number; end: number; foreign: boolean }[] = []
  for (let i = 0; i < line.length;) {
    const start = line[i].x
    let end = i
    let kind = ''
    let foreign = false
    let label = ''
    for (let j = i; j < Math.min(i + 4, line.length); j++) {
      if (j > i && line[j].x - line[j - 1].x - line[j - 1].width > 12) break
      label += ' ' + line[j].text.toLowerCase()
      const words = label.replace(/[^a-z0-9₱$€£¥]+/g, ' ').trim().split(' ')
      const last = words.at(-1)!
      const unit = currencies.has(last) || /^[₱$€£¥]$/.test(last) ? words.pop() : undefined
      const match = Object.entries(headings).find(([, pattern]) => pattern.test(words.join(' ')))
      if (match) {
        kind = match[0]
        foreign = !!unit && unit !== 'php' && unit !== '₱'
        end = j
      }
    }
    columns.push({ kind, start, end: line[end].x + line[end].width, foreign })
    i = end + 1
  }
  const names = columns.map(column => column.kind)
  const date = names.indexOf('date')
  const description = names.indexOf('description')
  const debit = names.indexOf('debit')
  if (date < 0 || description <= date || debit <= description || names.lastIndexOf('debit') !== debit) return
  if (columns[debit].foreign) throw new Error('This statement has a debit column in a currency other than PHP.')
  const credits = names.flatMap((name, i) => name === 'credit' ? [i] : [])
  const boundaries = columns.slice(1).map((column, i) => (columns[i].end + column.start) / 2)
  if (boundaries.some((value, i) => i > 0 && value <= boundaries[i - 1])) return
  return { date, description, debit, credits, boundaries }
}

function split(line: Piece[], columns: Columns) {
  const cells = Array.from({ length: columns.boundaries.length + 1 }, (): Piece[] => [])
  for (const piece of line) {
    const x = amount.test(piece.text.trim()) ? piece.x + piece.width : piece.x
    const index = columns.boundaries.findIndex(boundary => x < boundary)
    cells[index < 0 ? cells.length - 1 : index].push(piece)
  }
  return cells.map(combine)
}

const months = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december']

function calendarDay(text: string) {
  const value = text.trim().replace(/\s*([/-])\s*/g, '$1')
  if (/^\d{1,2}([/-])\d{1,2}\1(?:\d{2}|\d{4})$/.test(value)) return value
  const iso = /^(\d{4})([/-])(\d{1,2})\2(\d{1,2})$/.exec(value)
  if (iso) return iso[1] + '-' + iso[3].padStart(2, '0') + '-' + iso[4].padStart(2, '0')
  const parts = value.toLowerCase().split(/[ ,\-]+/)
  if (parts.length !== 3 || !/^\d{4}$/.test(parts[2])) return
  const [day, name] = /^\d/.test(parts[0]) ? parts : [parts[1], parts[0]]
  const month = months.findIndex(full => name === full || name === full.slice(0, 3) || (name === 'sept' && full === 'september'))
  if (!/^\d{1,2}$/.test(day) || month < 0) return
  return parts[2] + '-' + String(month + 1).padStart(2, '0') + '-' + day.padStart(2, '0')
}

function nonzero(value: string) {
  return value !== '' && !/^(?:[-‐‑‒–—−]+|(?:₱|PHP)?\s*0+(?:\.0+)?)$/i.test(value)
}

export function parseStatementRows(pages: StatementPage[]): ImportSheet['rows'] {
  if (!pages.some(page => page.items.length)) throw new Error('This PDF has no selectable text. Use a text-based statement or CSV.')
  const rows: ImportSheet['rows'] = [{ rowNumber: 1, cells: ['Date', 'Description', 'Debit'] }]
  let foundHeader = false
  for (const { items, pageNumber } of pages) {
    let columns: Columns | undefined
    let continuationUntil = -Infinity
    for (const line of lines(items)) {
      const currency = /^(?:account |statement )?currency:?\s+([a-z]{3})$/i.exec(combine(line))?.[1].toLowerCase()
      if (currency && currency !== 'php' && currencies.has(currency)) throw new Error('This statement is in a currency other than PHP.')
      const header = layout(line)
      if (header) {
        foundHeader = true
        columns = header
        continuationUntil = -Infinity
        continue
      }
      if (!columns) {
        if (line.length >= 3 && line.slice(0, 3).some(piece => calendarDay(piece.text)) && line.some(piece => amount.test(piece.text.trim()))) {
          throw new Error('The transaction table on page ' + pageNumber + ' has an unsupported layout. Use CSV or Excel.')
        }
        continue
      }
      const cells = split(line, columns)
      const date = calendarDay(cells[columns.date])
      const description = cells[columns.description]
      const debit = cells[columns.debit]
      if (nonzero(debit) && !summary.test(description) && (date || description)) {
        if (!date) throw new Error('Could not read a transaction date on page ' + pageNumber + '. Use CSV or Excel.')
        if (columns.credits.some(index => nonzero(cells[index]))) {
          throw new Error('A transaction on page ' + pageNumber + ' has both debit and credit amounts. Use CSV or Excel.')
        }
        if (rows.length > maxImportRows) throw new Error('Choose a statement with up to ' + maxImportRows + ' debit rows.')
        rows.push({ rowNumber: rows.length + 1, sourcePage: pageNumber, cells: [date, description, debit] })
      } else if (line[0].y <= continuationUntil && description && !summary.test(description) && cells.filter(Boolean).length === 1) {
        rows[rows.length - 1].cells[1] += ' ' + description
      } else {
        continuationUntil = -Infinity
        continue
      }
      continuationUntil = line[0].y + Math.max(4, line[0].height * 1.65)
    }
  }
  if (!foundHeader) throw new Error('Unsupported layout. Choose a statement with Date, Description and a separate Debit, Withdrawal or Purchase column.')
  if (rows.length === 1) throw new Error('No debit rows were found in this statement.')
  return rows
}
