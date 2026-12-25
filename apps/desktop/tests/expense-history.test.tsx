import { useState, type ComponentProps } from 'react'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { ExpenseHistory } from '../src/finance/expenses/ExpenseHistory'
import { getSampleExpenses } from '../src/finance/sample/sampleData'
import { FinanceScreen } from '../src/screens/FinanceScreen'

const sample = getSampleExpenses('2026-12-14')[0]
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

function History(props: Omit<ComponentProps<typeof ExpenseHistory>, 'grouped' | 'onGroupedChange'>) {
  const [grouped, setGrouped] = useState(false)
  return <ExpenseHistory {...props} grouped={grouped} onGroupedChange={setGrouped} />
}

afterEach(() => { vi.useRealTimers() })

test('group tabs preserve the expense view and use the selected month independently of Overview', ({ onTestFinished }) => {
  const errors = vi.spyOn(console, 'error')
  onTestFinished(() => { errors.mockRestore() })
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-14T04:00:00Z'))
  render(<FinanceScreen />)
  click('Expense Groups')
  click('Personal')
  click('Expenses')
  const filters = () => within(screen.getByRole('form', { name: 'Expense history filters' }))
  fireEvent.change(filters().getByLabelText('Month'), { target: { value: '2026-11' } })
  fireEvent.change(filters().getByLabelText('Category'), { target: { value: 'transport' } })
  click('Grouped by day')
  click('Categories')
  click('Recurring')
  click('Expenses')
  expect(errors.mock.calls.flat()).not.toContainEqual(expect.stringContaining('two children with the same key'))
  expect(screen.getByRole('button', { name: 'Grouped by day' })).toHaveAttribute('aria-pressed', 'true')
  expect(filters().getByLabelText('Month')).toHaveValue('2026-11')
  expect(filters().getByLabelText('Category')).toHaveDisplayValue('Transport')
  expect(screen.getByText('Total spent').closest('.expense-period')).toHaveTextContent('₱215.00')
  click('Dashboard')
  const dashboardMonth = () => screen.getByRole('navigation', { name: 'Dashboard month' })
  expect(dashboardMonth()).toHaveTextContent('November 2026')
  click('Expenses')
  click('All months')
  click('Dashboard')
  expect(dashboardMonth()).toHaveTextContent('November 2026')
  click('Next month')
  click('Expenses')
  expect(filters().getByLabelText('Month')).toHaveValue('2026-12')
  expect(filters().getByLabelText('Category')).toHaveDisplayValue('All Categories')
  expect(screen.getByRole('button', { name: 'Grouped by day' })).toHaveAttribute('aria-pressed', 'true')
  fireEvent.change(filters().getByLabelText(/^Day/), { target: { value: '2026-11-01' } })
  click('Dashboard')
  expect(dashboardMonth()).toHaveTextContent('November 2026')
  click('Overview')
  expect(screen.getByLabelText('Month')).toHaveValue('2026-12')
})

test.each([
  ['2026-12', '', '', 'Dec 1, 2026 – Dec 31, 2026'],
  ['2026-12', '', '2026-12-14', 'Dec 1, 2026 – Dec 14, 2026'],
  ['2024-02', '', '', 'Feb 1, 2024 – Feb 29, 2024'],
  ['2026-12', '2026-12-05', '', 'Dec 5, 2026'],
  ['', '', '', 'All months'],
])('grouped history shows the selected period %s %s %s', (month, day, through, period) => {
  const expense = { ...sample, date: day || (month ? month + '-01' : sample.date), amountCentavos: 12345 }
  render(<History expenses={[expense]} empty="" month={month} day={day} through={through} />)
  click('Grouped by day')

  const summary = screen.getByText('Total spent').closest('.expense-period')
  expect(summary).toHaveTextContent(period)
  expect(summary).toHaveTextContent('1 expense')
  expect(summary).toHaveTextContent('₱123.45')
  expect(screen.queryByText(/matching expense/)).toBeNull()
  expect(screen.queryByText(/Page 1 of/)).toBeNull()
})

test('removing the only expense on the last page returns to the remaining rows', () => {
  const expenses = Array.from({ length: 26 }, (_, index) => ({ ...sample, id: String(index) }))
  const props = { expenses, empty: '', month: '2026-12', day: '', through: '' }
  const { rerender } = render(<History {...props} />)
  click('Next')
  rerender(<History {...props} expenses={expenses.slice(0, 25)} />)
  expect(screen.getByRole('table').querySelectorAll('tbody tr')).toHaveLength(25)
  expect(screen.queryByText(/Page 2 of/)).toBeNull()
  rerender(<History {...props} />)
  expect(screen.getByText('Page 1 of 2')).toBeVisible()
})

test('table and grouped history keep the same page and full daily totals across the 25-row boundary', () => {
  const expenses = Array.from({ length: 26 }, (_, index) => ({
    ...sample, id: String(index + 1), title: 'Purchase ' + (index + 1), amountCentavos: 1250,
  }))
  const props = { expenses, empty: '', month: '2026-12', day: '', through: '' }
  const { rerender } = render(<History {...props} />)
  expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled()
  expect(screen.getByRole('table').querySelectorAll('tbody tr')).toHaveLength(25)
  expect(screen.queryByText('Purchase 26')).toBeNull()
  click('Next')
  expect(screen.getByText('Page 2 of 2')).toBeVisible()
  expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled()
  expect(screen.getByRole('table').querySelectorAll('tbody tr')).toHaveLength(1)
  expect(screen.getByText('Purchase 26')).toBeVisible()
  expect(screen.getByRole('region', { name: 'Expense history' })).toHaveTextContent('26 matching expenses · ₱325.00 total')

  click('Grouped by day')
  expect(screen.getByText('Page 2 of 2')).toBeVisible()
  expect(screen.getByRole('list')).toHaveTextContent('Purchase 26')
  function checkTotals() {
    expect(screen.getAllByText('26 expenses')).toHaveLength(2)
    const day = screen.getByRole('region', { name: 'Dec 1, 2026' })
    expect(within(day).getByText('₱325.00')).toBeVisible()
    expect(screen.getByText('Total spent').closest('.expense-period')).toHaveTextContent('₱325.00')
  }
  checkTotals()
  click('Previous')
  expect(screen.getAllByRole('listitem')).toHaveLength(25)
  checkTotals()
  click('Next')
  click('Table')
  expect(screen.getByText('Page 2 of 2')).toBeVisible()
  expect(screen.getByText('Purchase 26')).toBeVisible()
  rerender(<History {...props} filterKey="groceries" />)
  expect(screen.getByText('Page 1 of 2')).toBeVisible()
})
