import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FinanceScreen } from '../src/screens/FinanceScreen'

const region = (name: string) => within(screen.getByRole('region', { name }))
const navigation = (name: string) => within(screen.getByRole('navigation', { name }))

function openGroup(name: string) {
  fireEvent.click(navigation('Finance navigation').getByRole('button', { name: 'Expense Groups' }))
  fireEvent.click(screen.getByRole('button', { name }))
}

function switchGroup(value: string) {
  fireEvent.change(screen.getByRole('combobox', { name: 'Switch expense group' }), { target: { value } })
}

function saveTarget(value: string) {
  const dialog = within(screen.getByRole('dialog'))
  fireEvent.change(dialog.getByLabelText(/Monthly target/), { target: { value } })
  fireEvent.click(dialog.getByRole('button', { name: 'Save budget' }))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-14T04:00:00Z'))
})

afterEach(() => {
  sessionStorage.clear()
  vi.useRealTimers()
})

test('Overview limits spending breakdowns while the dashboard reconciles all eleven categories', () => {
  const expenses = Array.from({ length: 11 }, (_, index) => {
    const id = String(index + 1).padStart(2, '0')
    return {
      id, groupId: 'personal', date: '2026-12-01', title: 'Purchase ' + id,
      categoryId: id, categoryName: 'Category ' + id, merchant: 'Merchant ' + id,
      amountCentavos: 100, paymentMethod: 'Cash', paymentProvider: '',
    }
  })
  sessionStorage.setItem('finance.sampleExpenses.v2', JSON.stringify({ expenses, schedules: [], paidBillIds: [] }))
  render(<FinanceScreen />)
  expect(region('Spending by category').getAllByRole('listitem')).toHaveLength(10)
  expect(region('Spending by merchant').getAllByRole('listitem')).toHaveLength(10)

  openGroup('Personal')
  expect(region('Monthly budget').getByText('₱11.00')).toBeVisible()
  const categories = region('Spending by category').getAllByRole('listitem')
  expect(categories).toHaveLength(11)
  for (const row of categories) expect(row).toHaveTextContent('₱1.00')
  fireEvent.click(within(categories[10]).getByRole('button', { name: /Category 11/ }))
  const table = region('Expense history').getByRole('table')
  expect(within(table).getAllByRole('row')).toHaveLength(2)
  expect(table).toHaveTextContent('Purchase 11')
})

test('a dashboard category opens only that group’s expenses through the report cutoff', () => {
  render(<FinanceScreen />)
  openGroup('Household')
  const categories = region('Spending by category')
  fireEvent.click(categories.getByRole('button', { name: /Groceries/ }))
  const history = region('Expense history')
  expect(history.getByRole('table')).toHaveTextContent('Weekly groceries')
  expect(history.getByRole('table')).toHaveTextContent('₱1,599.50')
  expect(within(history.getByRole('table')).getAllByRole('row')).toHaveLength(2)
  expect(history.queryByText('Pantry restock')).toBeNull()
})

test('incoming bills stay the same across report months and open the group’s Billing tab', () => {
  render(<FinanceScreen />)
  openGroup('Personal')
  const unpaid = () => region('Incoming bills').getAllByRole('listitem').map(row => row.textContent)
  const december = unpaid()
  expect(december).toEqual([expect.stringMatching(/Dec 15, 2026.*₱324\.50/), expect.stringMatching(/Jan 15, 2027.*₱227\.75/)])
  fireEvent.click(navigation('Dashboard month').getByRole('button', { name: 'Previous month' }))
  expect(unpaid()).toEqual(december)
  fireEvent.click(region('Incoming bills').getByRole('button', { name: 'View billing' }))
  expect(navigation('Expense group views').getByRole('button', { name: 'Billing' })).toHaveAttribute('aria-current', 'page')
  const upcoming = region('Upcoming bills')
  expect(upcoming.getByRole('row', { name: /Dec 15, 2026/ })).toHaveTextContent('₱324.50')
  expect(upcoming.getByRole('row', { name: /Jan 15, 2027/ })).toHaveTextContent('₱227.75')
  fireEvent.click(navigation('Expense group views').getByRole('button', { name: 'Dashboard' }))
  switchGroup('travel')
  expect(region('Incoming bills').getByText('No unpaid bills.')).toBeVisible()
})

test('a valid budget edit updates Overview and stays scoped to the group and month', () => {
  render(<FinanceScreen />)
  openGroup('Personal')
  fireEvent.click(region('Monthly budget').getByRole('button', { name: 'Edit budget' }))
  saveTarget('0')
  const edit = within(screen.getByRole('dialog'))
  expect(edit.getByRole('alert')).toHaveTextContent('greater than zero')
  saveTarget('2000.755')
  expect(edit.getByRole('alert')).toHaveTextContent('two decimal places')
  saveTarget('2000.75')
  expect(region('Monthly budget').getByText('₱2,000.75')).toBeVisible()
  fireEvent.click(navigation('Dashboard month').getByRole('button', { name: 'Previous month' }))
  expect(region('Monthly budget').getByText('₱1,400.00')).toBeVisible()
  fireEvent.click(navigation('Dashboard month').getByRole('button', { name: 'This month' }))
  switchGroup('household')
  expect(region('Spending summary').getByRole('button', { name: 'Set Budget' })).toBeVisible()
  fireEvent.click(navigation('Finance navigation').getByRole('button', { name: 'Overview' }))
  expect(screen.getByRole('region', { name: 'Budget progress' })).toHaveTextContent('₱737.25 of ₱2,000.75')
})

test('removing a default target keeps the expenses and allows setting a new budget', () => {
  render(<FinanceScreen />)
  openGroup('Personal')
  fireEvent.click(region('Monthly budget').getByRole('button', { name: 'Remove budget' }))
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove budget' }))
  expect(region('Spending summary').getByText('₱737.25')).toBeVisible()
  fireEvent.click(region('Spending summary').getByRole('button', { name: 'Set Budget' }))
  saveTarget('800')
  expect(region('Monthly budget').getByText('₱800.00')).toBeVisible()
  expect(region('Monthly budget').getByText('₱62.75')).toBeVisible()
})
