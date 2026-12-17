import { expect, test } from 'vitest'
import { guessColumns, normalizeRow, previewRows } from '../src/finance/imports/importRows'

const values = { title: '  Lunch  ', merchant: ' Café 日本 ', amount: '₱1,234.05', date: '2026-12-14' }

test('maps bank and spreadsheet headers, including legacy merchant-only descriptions', () => {
  expect(guessColumns(['Posting Date', 'Debit', 'Title', 'Vendor'])).toEqual({
    date: '0', amount: '1', title: '2', merchant: '3',
  })
  expect(guessColumns(['Merchant', 'Date', 'Amount (PHP)'])).toEqual({
    title: '0', date: '1', amount: '2', merchant: '',
  })
})

test('normalizes PHP amounts and keeps calendar dates and Unicode names', () => {
  expect(normalizeRow(values, '')).toEqual({
    title: 'Lunch', merchant: 'Café 日本', amountCentavos: 123405, date: '2026-12-14',
  })
  expect(normalizeRow({ ...values, amount: 'PHP 0.01', date: '29/2/2024' }, '')).toMatchObject({
    amountCentavos: 1, date: '2024-02-29',
  })
  const ambiguous = { ...values, date: '11-12-2026' }
  expect(() => normalizeRow(ambiguous, '')).toThrow(/date order/)
  expect(normalizeRow(ambiguous, 'dmy').date).toBe('2026-12-11')
  expect(normalizeRow(ambiguous, 'mdy').date).toBe('2026-11-12')
})

test('rejects invalid currencies, grouping, precision, dates and lengths', () => {
  for (const amount of ['USD 1', '0', '-50', '(500)', '12,34.56', '12.345', '21474836.48']) {
    expect(() => normalizeRow({ ...values, amount }, '')).toThrow()
  }
  for (const invalid of [{ date: '2026-02-29' }, { title: ' ' }, { merchant: 'x'.repeat(101) }]) {
    expect(() => normalizeRow({ ...values, ...invalid }, '')).toThrow()
  }
})

test('warns on saved and repeated rows, selects only the first new match and retains source row numbers', () => {
  const headers = ['Date', 'Description', 'Amount', 'Merchant']
  const rows = [
    { rowNumber: 1, cells: headers },
    ...['', 'café 日本', 'Another', ' ANOTHER ', 'Bakery'].map((merchant, i) => ({
      rowNumber: i + 3, cells: [values.date, 'lunch', i === 4 ? '0' : '1234.05', merchant],
    })),
  ]
  const result = previewRows({ name: 'Food', rows }, guessColumns(headers), '', [normalizeRow(values, '')])
  expect([...result.selected]).toEqual([5])
  expect(result.saved.has(result.rows[0].key!)).toBe(true)
  expect(result.saved.has(result.rows[1].key!)).toBe(true)
  expect(result.repeated.has(result.rows[2].key!)).toBe(true)
  expect(result.rows[4]).toMatchObject({ rowNumber: 7, error: expect.stringMatching(/zero/) })
})
