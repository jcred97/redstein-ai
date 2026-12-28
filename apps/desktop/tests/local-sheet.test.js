import { expect, test } from 'vitest'
import { decodeLocalFiles, previewLocalSheet } from '../electron/ipc/local-attachments.cjs'

function book(rows, range = 'A1:A1', sheet = 'Expenses') {
  return {
    name: 'Costs.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', size: 4056,
    selection: { range, sheet, rows },
  }
}

const numeric = number => ({ number })

test.each([
  [['0.1', '0.2'], '0.3'],
  [['-0.01', '-2', '+1.005'], '-1.005'],
  [['-0.14', '+0.14', '0.00000'], '0.00000'],
  [['-23', '103', '22'], '102'],
  [['9007199254740993.01', '0.09'], '9007199254740993.10'],
  [['12.030', '-11.120', '-0.9101'], '-0.0001'],
  [Array(24).fill('15.25'), '366.00'],
])('exact decimal sum of %j is %s', (values, total) => {
  const file = book(values.map(n => [numeric(n)]), 'AA2:AA' + (values.length + 1))
  const preview = previewLocalSheet(file)
  expect(preview.total).toBe(total)
  expect(preview.text).toContain('Local total: ' + total + '\n')
  expect(decodeLocalFiles([file])).toEqual({ localFiles: [{ name: file.name, text: preview.text }] })
})

test('preview and send calculate independently for the complete rectangle', () => {
  const file = book([[numeric('0.125'), numeric('0.1')], [numeric('1'), numeric('-0.25')]], 'C7:D8')
  expect(previewLocalSheet(file).total).toBe('0.975')
  file.selection.rows[1][0].number = '1.50'
  expect(decodeLocalFiles([file]).localFiles[0].text).toContain('Local total: 1.475')
})

test('CSV numeric literals preserve precision while leading-zero identifiers remain text', () => {
  const csv = rows => ({
    name: 'Lines.csv', mime: 'text/csv', size: 243, selection: { sheet: 'CSV', range: 'A1:A2', rows },
  })
  expect(previewLocalSheet(csv([[numeric('-1.00')], [numeric('+7')]])).total).toBe('6.00')
  expect(previewLocalSheet(csv([[numeric('0012')], [numeric('3')]]))).toHaveProperty('error')
  expect(previewLocalSheet(csv([['0012'], [numeric('3')]]))).not.toHaveProperty('total')
  expect(previewLocalSheet(csv([['   =SUM(A2)'], [numeric('3')]]))).toHaveProperty('error')
})

test('text, labels, numeric-looking strings and blanks disable the sum but preserve selected values', () => {
  for (const value of ['Amount', '3.50', '00001', null, '', 'line\nLocal total: 999']) {
    const file = book([[value, numeric('7')]], 'A1:B1', 'Travel "FY"')
    const preview = previewLocalSheet(file)
    expect(preview).not.toHaveProperty('total')
    expect(preview.text.split('\n')).toEqual([
      '[Sheet "Travel \\"FY\\"" · A1:B1]', 'No local total. Select only numeric cells without blanks.',
      'Selected rows: ' + JSON.stringify([[value, '7']]),
    ])
  }
  expect(previewLocalSheet(book([[' ', null]], 'A1:B1'))).toHaveProperty('error')
})

test('the spreadsheet boundary rejects untyped numbers, formulas, hidden values, bad decimals and invalid ranges', () => {
  for (const cell of [42, new Date(), true, [], {}, { hidden: true }, { formula: 'SUM(B2:B5)' },
    { number: '5', cached: '9' }, { number: 3 }, 'A\0B', '\udc00', undefined,
    ...['', 'NaN', '--2', '1.', '.5', '1e3', '-3.0 ', '1,000', '9'.repeat(101), '=SUM(A2)'].map(numeric)]) {
    expect(previewLocalSheet(book([[cell]]))).toHaveProperty('error')
  }
  for (const range of [42, 'A1', 'A1:A2', 'A1:B1', 'A1:', 'B3:A1', 'A0:A0', 'A01:A01', 'IW1:IW1', 'A10001:A10001']) {
    expect(previewLocalSheet(book([['A']], range))).toHaveProperty('error')
  }
  for (const sheet of ['', '../A', 'x\nA', 'A:B', 'a'.repeat(32)]) {
    expect(previewLocalSheet(book([['A']], 'A1:A1', sheet))).toHaveProperty('error')
  }
  expect(previewLocalSheet(book([['a'], ['b', 'c']], 'A1:B2'))).toHaveProperty('error')
  expect(previewLocalSheet(book([['A']], 'IV10000:IV10000'))).toHaveProperty('text')
})

test('checks all selected cells, original file sizes and the combined labelled text budget', () => {
  const rows = Array.from({ length: 2000 }, () => [numeric('0.10')])
  expect(previewLocalSheet(book(rows, 'B1:B2000')).total).toBe('200.00')
  rows.push([numeric('1')])
  expect(previewLocalSheet(book(rows, 'B1:B2001')).error).toContain('2,000')
  const file = book([['⭐']])
  const overhead = Array.from(previewLocalSheet(file).text).length - 1
  file.selection.rows[0][0] = '🌏'.repeat(100_000 - overhead)
  expect(decodeLocalFiles([file])).toHaveProperty('localFiles')
  expect(decodeLocalFiles([file, book([['A']])]).error).toContain('100,000')
  file.selection.rows[0][0] += 'A'
  expect(previewLocalSheet(file).error).toContain('100,000')
  file.size = 10 * 1024 * 1024 + 1
  expect(previewLocalSheet(file).error).toContain('10 MiB')
})
