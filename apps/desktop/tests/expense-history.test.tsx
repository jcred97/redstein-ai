import { fireEvent, render, screen, within } from '@testing-library/react'
import { expect, test } from 'vitest'
import { ExpenseHistory } from '../src/finance/ExpenseHistory'
import { getSampleExpenses } from '../src/finance/sampleData'

const sample = getSampleExpenses('2026-12-14')[0]
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

test.each([
  ['2026-12', '', '', 'Dec 1, 2026 – Dec 31, 2026'],
  ['2026-12', '', '2026-12-14', 'Dec 1, 2026 – Dec 14, 2026'],
  ['2024-02', '', '', 'Feb 1, 2024 – Feb 29, 2024'],
  ['2026-12', '2026-12-05', '', 'Dec 5, 2026'],
  ['', '', '', 'All months'],
])('grouped history shows the selected period %s %s %s', (month, day, through, period) => {
  const expense = { ...sample, date: day || (month ? month + '-01' : sample.date), amountCentavos: 12345 }
  render(<ExpenseHistory expenses={[expense]} empty="" month={month} day={day} through={through} />)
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
  const { rerender } = render(<ExpenseHistory {...props} />)
  click('Next')
  rerender(<ExpenseHistory {...props} expenses={expenses.slice(0, 25)} />)
  expect(screen.getByRole('table').querySelectorAll('tbody tr')).toHaveLength(25)
  expect(screen.queryByText(/Page 2 of/)).toBeNull()
  rerender(<ExpenseHistory {...props} />)
  expect(screen.getByText('Page 1 of 2')).toBeVisible()
})

test('table and grouped history keep the same page and full daily totals across the 25-row boundary', () => {
  const expenses = Array.from({ length: 26 }, (_, index) => ({
    ...sample, id: String(index + 1), title: 'Purchase ' + (index + 1), amountCentavos: 1250,
  }))
  const props = { expenses, empty: '', month: '2026-12', day: '', through: '' }
  const { rerender } = render(<ExpenseHistory {...props} />)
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
  rerender(<ExpenseHistory {...props} filterKey="groceries" />)
  expect(screen.getByText('Page 1 of 2')).toBeVisible()
})
