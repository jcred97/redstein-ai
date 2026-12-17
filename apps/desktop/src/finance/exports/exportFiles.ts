import type { Content } from 'pdfmake/interfaces'
import type { SheetData } from 'write-excel-file/browser'
import type { SampleExpense } from '../sample/sampleData'

export type ExportFormat = 'csv' | 'xlsx' | 'pdf'

const headers = [
  'Date', 'Time (Asia/Manila)', 'Title', 'Merchant', 'Amount (PHP)', 'Category', 'Payment Method', 'Payment Provider', 'Notes',
]

function cells(row: SampleExpense) {
  return [
    row.date, row.time ?? '', row.title, row.merchant, row.amountCentavos / 100,
    row.categoryName, row.paymentMethod, row.paymentProvider, '',
  ]
}

function csvCell(value: string | number) {
  if (typeof value === 'number') return '"' + value.toFixed(2) + '"'
  const formula = /^[\s\u0000-\u001f]*[=+@-]|^[\t\r\n]/u.test(value)
  return '"' + (formula ? "'" : '') + value.replaceAll('"', '""') + '"'
}

function csv(expenses: SampleExpense[]) {
  const rows = [headers, ...expenses.map(cells)].map(row => row.map(csvCell).join(','))
  return new Blob(['\uFEFF', rows.join('\r\n'), '\r\n'], { type: 'text/csv;charset=utf-8' })
}

async function workbook(expenses: SampleExpense[]) {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  const data: SheetData = [headers.map(value => ({ value, type: String, fontWeight: 'bold' }))]
  for (const expense of expenses) {
    data.push(cells(expense).map(value => typeof value === 'number'
      ? { value, type: Number, format: '#,##0.00' }
      : { value, type: String, wrap: true }))
  }
  return writeXlsxFile(data, {
    sheet: 'Expenses', stickyRowsCount: 1,
    columns: [14, 22, 30, 25, 18, 22, 22, 25, 40].map(width => ({ width })),
  }).toBlob()
}

async function pdf(expenses: SampleExpense[]) {
  const [{ default: pdfMake }, { default: fonts }] = await Promise.all([
    import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts'),
  ])
  pdfMake.addVirtualFileSystem(fonts)
  const total = expenses.reduce((sum, row) => sum + row.amountCentavos, 0)
  const content: Content[] = [
    { text: 'Expenses', fontSize: 22, bold: true, marginBottom: 8 },
    { text: 'Expense count: ' + expenses.length },
    { text: 'Total: PHP ' + (total / 100).toFixed(2), bold: true, marginBottom: 6 },
    { text: 'Sample data · All matching expenses · Times in Asia/Manila', color: '#555555', marginBottom: 8 },
  ]
  if (!expenses.length) content.push('No expenses match the selected filters.')
  for (const row of expenses) {
    content.push({
      marginTop: 12,
      unbreakable: !/[\r\n\u2028\u2029]/.test(row.title + row.categoryName + row.merchant),
      stack: [
        { text: row.title + ' - PHP ' + (row.amountCentavos / 100).toFixed(2), fontSize: 12, bold: true },
        'Date: ' + row.date + (row.time ? '     Time: ' + row.time : ''),
        'Category: ' + row.categoryName,
        'Merchant: ' + (row.merchant || '-'),
        'Payment Method: ' + (row.paymentMethod || '-'),
        'Payment Provider: ' + (row.paymentProvider || '-'),
      ],
    })
  }
  return pdfMake.createPdf({
    info: { title: 'Expenses', author: 'Redstein' },
    pageSize: 'A4', defaultStyle: { fontSize: 10, lineHeight: 1.2 }, content,
    footer: (page, pages) => ({ text: page + ' / ' + pages, alignment: 'center', fontSize: 9 }),
  }).getBlob()
}

export async function exportExpenses(expenses: SampleExpense[], format: ExportFormat): Promise<Blob> {
  if (format === 'pdf') return pdf(expenses)
  if (format === 'xlsx') return workbook(expenses)
  return csv(expenses)
}
