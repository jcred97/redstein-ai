import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FinanceScreen } from '../src/screens/FinanceScreen'
import { SampleExpensesProvider, useSampleExpenses } from '../src/finance/sample/sampleExpenses'
import { getSampleExpenses } from '../src/finance/sample/sampleData'
import * as files from '../src/finance/exports/exportFiles'

const today = '2026-12-15'
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const history = () => screen.getByRole('region', { name: 'Expense history' })
const dialog = () => within(screen.getByRole('dialog'))

function openExpenses() {
  render(<FinanceScreen />)
  click('Expense Groups')
  click('Personal')
  click('Expenses')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(today + 'T04:00:00Z'))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  sessionStorage.clear()
})

test('preview skips invalid and duplicate rows and imports selected purchases into one group', async () => {
  openExpenses()
  click('Import Expenses')
  const file = new File([[
    'Date,Title,Merchant,Amount',
    '2026-12-10,Lunch,Cafe,25.45',
    '2026-12-10,Lunch,Cafe,25.45',
    '2026-12-10,Invalid,Cafe,-5',
    '2026-12-05,Ride to work,Grab,185.00',
    '2026-12-11,Dinner,Cafe,75.05',
  ].join('\n')], 'purchases.csv')
  fireEvent.change(dialog().getByLabelText(/Expense file/), { target: { files: [file] } })
  await waitFor(() => expect(dialog().getByRole('button', { name: 'Preview expenses' })).toBeEnabled())
  click('Preview expenses')
  expect(dialog().getByLabelText('Import row 2')).toBeChecked()
  expect(dialog().getByLabelText('Import row 3')).not.toBeChecked()
  expect(dialog().getByLabelText('Import row 4')).toBeDisabled()
  expect(dialog().getByLabelText('Import row 5')).not.toBeChecked()
  fireEvent.click(dialog().getByLabelText('Import row 6'))
  fireEvent.change(dialog().getByLabelText('Category for selected expenses'), { target: { value: 'groceries' } })
  click('Import 1 expense')
  expect(history()).toHaveTextContent('4 matching expenses · ₱762.70 total')
  expect(history()).toHaveTextContent('Lunch')
  expect(history()).not.toHaveTextContent('Dinner')
  fireEvent.change(screen.getByLabelText('Switch expense group'), { target: { value: 'household' } })
  expect(history()).not.toHaveTextContent('Lunch')
  click('Overview')
  expect(screen.getByRole('region', { name: 'Spent this month' })).toHaveTextContent('₱762.70')
})

test('an invalid batch or category never saves a partial import', () => {
  const { result } = renderHook(useSampleExpenses, {
    wrapper: ({ children }) => <SampleExpensesProvider today={today}>{children}</SampleExpensesProvider>,
  })
  const valid = { title: 'Lunch', amountCentavos: 100, merchant: '', date: today }
  const before = result.current.expenses
  expect(() => result.current.importExpenses('personal', 'insurance', [valid])).toThrow(/category/)
  expect(() => result.current.importExpenses('personal', 'groceries', [valid, { ...valid, date: '2026-02-30' }])).toThrow()
  expect(result.current.expenses).toEqual(before)
  expect(sessionStorage.getItem('finance.sampleExpenses.v2')).toBeNull()
})

test.each(['csv', 'xlsx', 'pdf'])('a filtered %s export includes every page and reconciles to the grouped total', async format => {
  const sample = getSampleExpenses(today)[0]
  const purchases = Array.from({ length: 27 }, (_, i) => ({
    ...sample, id: String(i), title: 'Lunch ' + i, amountCentavos: 101, paymentMethod: 'Cash', paymentProvider: '',
  }))
  const expenses = [...purchases, ...getSampleExpenses(today)]
  sessionStorage.setItem('finance.sampleExpenses.v2', JSON.stringify({ expenses, schedules: [], paidBillIds: [] }))
  const generate = vi.spyOn(files, 'exportExpenses').mockResolvedValue(new Blob())
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:test' }
    static revokeObjectURL() {}
  })
  openExpenses()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'Lunch' } })
  expect(screen.getByRole('button', { name: 'Export Expenses' })).toBeDisabled()
  await waitFor(() => expect(history()).toHaveTextContent('27 matching expenses · ₱27.27 total'))
  click('Grouped by day')
  click('Next')
  expect(history()).toHaveTextContent('₱27.27')
  click('Export Expenses')
  fireEvent.click(dialog().getByLabelText(new RegExp(format, 'i')))
  await act(async () => { click('Download') })
  expect(generate).toHaveBeenCalledTimes(1)
  const [rows, selectedFormat] = generate.mock.calls[0]
  expect(selectedFormat).toBe(format)
  expect(rows.map(row => row.id).sort()).toEqual(purchases.map(row => row.id).sort())
  expect(rows.reduce((sum, row) => sum + row.amountCentavos, 0)).toBe(2727)
})
