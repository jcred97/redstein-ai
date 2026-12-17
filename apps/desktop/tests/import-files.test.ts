import { expect, test } from 'vitest'
import { readImportFile } from '../src/finance/imports/importFiles'
import { parseStatementRows, type StatementPage } from '../src/finance/imports/statementRows'

test('CSV retains quoted commas, line breaks and physical source row numbers', async () => {
  const csv = '\uFEFFDate,Title,Amount\r\n2026-12-15,"Lunch,\r\nsnack",1.05\r\n\r\n2026-12-16,Coffee,2'
  const [sheet] = await readImportFile(new File([csv], 'sample.CSV'))
  expect(sheet.rows).toEqual([
    { rowNumber: 1, cells: ['Date', 'Title', 'Amount'] },
    { rowNumber: 2, cells: ['2026-12-15', 'Lunch,\r\nsnack', '1.05'] },
    { rowNumber: 5, cells: ['2026-12-16', 'Coffee', '2'] },
  ])
})

test('UTF-16 TSV retains empty columns and peso notation', async () => {
  const text = '\uFEFFDate\tMerchant\tDebit\n2026-12-15\t\t₱2.50'
  const bytes = Uint16Array.from(text, character => character.charCodeAt(0))
  const [sheet] = await readImportFile(new File([bytes], 'sample.tsv'))
  expect(sheet.rows[1].cells).toEqual(['2026-12-15', '', '₱2.50'])
})

test('file errors reject invalid text and excessive inputs instead of importing partial rows', async () => {
  const read = (data: BlobPart, name = 'bad.csv') => readImportFile(new File([data], name))
  await expect(read('')).rejects.toThrow(/empty/)
  await expect(read('a,"b')).rejects.toThrow(/quotes/)
  await expect(read('a,b\n'.repeat(502))).rejects.toThrow(/500/)
  await expect(read(new Uint8Array(5 * 1024 * 1024 + 1))).rejects.toThrow(/5 MB/)
  await expect(read('data', 'sheet.xls')).rejects.toThrow(/xlsx/)
  await expect(read('data', 'sheet.xlsx')).rejects.toThrow(/workbook/)
})

test('workbook reads multiple sheets with calendar dates and unrounded amounts', async () => {
  const { default: write } = await import('write-excel-file/node')
  const workbook = await write([
    { sheet: 'First', data: [['Title', 'Amount'], ['Coffee', 25.123]] },
    { sheet: 'Second', data: [['Date'], [{ value: new Date('2026-12-15'), type: Date, format: 'yyyy-mm-dd' }]] },
  ]).toBuffer()
  const sheets = await readImportFile(new File([new Uint8Array(workbook)], 'receipts.xlsx'))
  expect(sheets.map(sheet => sheet.name)).toEqual(['First', 'Second'])
  expect(sheets[0].rows[1].cells).toEqual(['Coffee', '25.123'])
  expect(sheets[1].rows[1].cells).toEqual(['2026-12-15'])
})

test('a text PDF supplies only purchases with their original page numbers', async () => {
  const { default: pdf } = await import('pdfmake/build/pdfmake')
  const { default: fonts } = await import('pdfmake/build/vfs_fonts')
  pdf.addVirtualFileSystem(fonts)
  const statement = await pdf.createPdf({
    content: [{ table: { widths: [105, 180, 70, 70], body: [
      ['Date', 'Description', 'Debit', 'Credit'],
      ['2026-12-15', 'Coffee', '25.50', ''],
      ['2026-12-16', 'Transfer', '', '500.00'],
    ] } }],
  }).getBlob()
  const [sheet] = await readImportFile(new File([statement], 'statement.pdf'))
  expect(sheet.pdf).toEqual({ pagesWithoutText: [] })
  expect(sheet.rows).toEqual([
    { rowNumber: 1, cells: ['Date', 'Description', 'Debit'] },
    { rowNumber: 2, cells: ['2026-12-15', 'Coffee', '25.50'], sourcePage: 1 },
  ])
})

function line(y: number, ...cells: string[]): StatementPage['items'] {
  return cells.map((text, i) => ({ text, x: i * 110, y, height: 10, width: text.length * 5 })).filter(item => item.text)
}

test('statement extraction preserves wrapped descriptions, excludes totals and refuses ambiguous charges', () => {
  const header = line(10, 'Date', 'Description', 'Withdrawal', 'Deposit')
  const purchase = line(30, '15 Dec 2026', 'Groceries', '150.00')
  const page = (...items: StatementPage['items']) => parseStatementRows([{ pageNumber: 1, items }])
  expect(page(...header, ...purchase, ...line(40, '', 'Manila'), ...line(60, '2026-12-15', 'Total', '150.00')))
    .toEqual([{ rowNumber: 1, cells: ['Date', 'Description', 'Debit'] },
      { rowNumber: 2, cells: ['2026-12-15', 'Groceries Manila', '150.00'], sourcePage: 1 }])
  expect(() => page()).toThrow(/no selectable text/)
  expect(() => page(...line(10, 'Date', 'Description', 'Amount'), ...purchase)).toThrow(/unsupported layout/)
  expect(() => page(...line(10, 'Date', 'Description', 'Debit (USD)'), ...purchase)).toThrow(/other than PHP/)
  expect(() => page(...header, ...line(30, '2026-12-15', 'Transfer', '15', '40'))).toThrow(/both debit and credit/)
})
