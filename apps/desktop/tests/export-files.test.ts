import Papa from 'papaparse'
import { readSheet } from 'read-excel-file/browser'
import { expect, test } from 'vitest'
import { exportExpenses } from '../src/finance/exports/exportFiles'
import { getSampleExpenses } from '../src/finance/sample/sampleData'

const sample = getSampleExpenses('2026-12-15')[0]
const records = [
  { ...sample, title: '  =1+2', merchant: '+Cafe, "Market"', amountCentavos: 1111, time: '13:05' },
  { ...sample, id: 'second', title: 'Coffee\nand lunch', merchant: 'Ñora ₱', amountCentavos: 2222 },
]

function bytes(blob: Blob) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(blob)
  })
}

test('CSV preserves quotes, line breaks and centavos and neutralizes spreadsheet formulas', async () => {
  const file = await exportExpenses(records, 'csv')
  const data = new Uint8Array(await bytes(file))
  expect([...data.slice(0, 3)]).toEqual([239, 187, 191])
  const result = Papa.parse<string[]>(new TextDecoder().decode(data), { skipEmptyLines: true })
  expect(result.errors).toEqual([])
  expect(result.data).toHaveLength(3)
  expect(result.data[1]).toEqual([
    sample.date, '13:05', "'  =1+2", "'+Cafe, \"Market\"", '11.11', 'Groceries', 'Pay Later', 'SPayLater', '',
  ])
  expect(result.data[2].slice(2, 5)).toEqual(['Coffee\nand lunch', 'Ñora ₱', '22.22'])
})

test('Excel preserves literal text and numeric amounts across multiple history pages', async () => {
  const rows = Array.from({ length: 30 }, (_, index) => ({ ...records[index % 2], id: String(index) }))
  const file = await exportExpenses(rows, 'xlsx')
  const sheet = await readSheet(await bytes(file), 'Expenses', { trim: false })
  expect(sheet).toHaveLength(31)
  expect(sheet[1].slice(0, 5)).toEqual([sample.date, '13:05', records[0].title, records[0].merchant, 11.11])
  expect(sheet.slice(1).reduce((total, row) => total + Math.round(Number(row[4]) * 100), 0)).toBe(49995)
})

test('the generated PDF contains the selected purchases, count and exact total', async () => {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const file = await exportExpenses(records, 'pdf')
  const task = getDocument({ data: new Uint8Array(await bytes(file)), useSystemFonts: false })
  try {
    const document = await task.promise
    const page = await document.getPage(1)
    const content = await page.getTextContent()
    const text = content.items.map(item => 'str' in item ? item.str : '').join(' ').replace(/\s+/g, ' ')
    expect(text).toContain('Expense count: 2')
    expect(text).toContain('Total: PHP 33.33')
    expect(text).toContain('=1+2 - PHP 11.11')
    expect(text).toContain('Coffee and lunch - PHP 22.22')
    expect(text).toContain('Ñora ₱')
  } finally {
    await task.destroy()
  }
})
