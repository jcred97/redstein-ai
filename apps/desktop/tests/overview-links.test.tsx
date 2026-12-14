import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FinanceScreen } from '../src/screens/FinanceScreen'

const panel = (name: string) => within(screen.getByRole('region', { name }))
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }))
const history = () => screen.getByRole('region', { name: 'Expense history' })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-13T04:00:00Z'))
  const purchase = {
    groupId: 'personal', title: 'Lunch', date: '2026-12-12', merchant: 'Cafe',
    categoryId: 'groceries', categoryName: 'Groceries', paymentMethod: 'Cash', paymentProvider: '',
  }
  const expenses = [
    { ...purchase, id: 'first', amountCentavos: 100 },
    { ...purchase, id: 'second', amountCentavos: 200, merchant: ' cafe ' },
    { ...purchase, id: 'similar', amountCentavos: 400, merchant: 'Cafe Express' },
    { ...purchase, id: 'title', amountCentavos: 800, merchant: 'Bakery', title: 'Cafe' },
    { ...purchase, id: 'other', amountCentavos: 1600, groupId: 'household' },
    { ...purchase, id: 'future', amountCentavos: 3200, date: '2026-12-14' },
    { ...purchase, id: 'prior', amountCentavos: 6400, date: '2026-11-12', groupId: 'household' },
  ]
  sessionStorage.setItem('finance.sampleExpenses.v2', JSON.stringify({ expenses, schedules: [], paidBillIds: [] }))
  render(<FinanceScreen />)
  fireEvent.click(screen.getByText('1 included'))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Household' }))
})

afterEach(() => {
  sessionStorage.clear()
  vi.useRealTimers()
})

function returnToReport(link: HTMLElement, month: string) {
  click('Back to Overview')
  expect(link).toHaveFocus()
  expect(screen.getByLabelText('Month')).toHaveValue(month)
  expect(screen.getByText('2 included')).toBeVisible()
}

test('a recent expense opens only the selected purchase among identical titles and dates', () => {
  const link = panel('Recent expenses').getByRole('button', { name: /Lunch.*₱2\.00/ })
  fireEvent.click(link)
  expect(history()).toHaveTextContent('1 matching expense · ₱2.00 total')
  returnToReport(link, '2026-12')
})

test('merchant totals match only that merchant, group and reporting period', () => {
  const link = panel('Spending by merchant').getByRole('button', { name: /Cafe.*Personal.*₱3\.00/ })
  fireEvent.click(link)
  expect(history()).toHaveTextContent('2 matching expenses · ₱3.00 total')
  click('Full month')
  expect(history()).toHaveTextContent('3 matching expenses · ₱35.00 total')
  click(/Remove merchant filter/i)
  expect(history()).toHaveTextContent('5 matching expenses · ₱47.00 total')
  returnToReport(link, '2026-12')
})

test('a budget opens the selected group and month without changing the Overview period', () => {
  fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-11' } })
  const budget = panel('Budget progress')
  fireEvent.click(budget.getByText('Budgets by group'))
  const link = budget.getByRole('button', { name: /Household/ })
  fireEvent.click(link)
  expect(screen.getByLabelText('Switch expense group')).toHaveValue('household')
  expect(screen.getByRole('navigation', { name: 'Dashboard month' })).toHaveTextContent('November 2026')
  expect(screen.getByRole('region', { name: 'Monthly budget' })).toHaveTextContent('₱64.00')
  click('Previous month')
  returnToReport(link, '2026-11')
})
