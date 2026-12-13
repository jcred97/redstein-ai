import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { FinanceScreen } from '../src/screens/FinanceScreen'

const panel = (name: string) => within(screen.getByRole('region', { name }))

function openReport(day: string) {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(day + 'T04:00:00Z'))
  render(<FinanceScreen />)
  fireEvent.click(screen.getByText('1 included'))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Household' }))
}

afterEach(() => { vi.useRealTimers() })

test('the daily table accumulates both months through the current Manila day', () => {
  openReport('2026-12-13')
  const trend = panel('Spending trend')
  fireEvent.click(trend.getByText('Daily cumulative totals'))
  const table = within(trend.getByRole('table'))
  const rows = table.getAllByRole('row')
  expect(rows).toHaveLength(14)
  expect(table.getByRole('row', { name: '1 ₱1,924.00 ₱1,723.25' })).toBeVisible()
  expect(table.getByRole('row', { name: '5 ₱2,109.00 ₱1,723.25' })).toBeVisible()
  expect(table.getByRole('row', { name: '13 ₱4,499.75 ₱3,771.25' })).toBeVisible()
  const recent = panel('Recent expenses').getAllByRole('listitem')
  expect(recent).toHaveLength(5)
  expect(recent[0]).toHaveTextContent('Fresh Market')
  expect(recent[1]).toHaveTextContent('Meralco')
  expect(recent[2]).toHaveTextContent('Grab')
})

test('the comparison stops at the end of the shorter month', () => {
  openReport('2026-12-31')
  const trend = panel('Spending trend')
  fireEvent.click(trend.getByText('Daily cumulative totals'))
  const table = within(trend.getByRole('table'))
  expect(table.getByRole('row', { name: '30 ₱5,373.00 ₱3,986.25' })).toBeVisible()
  expect(table.getByRole('row', { name: '31 ₱5,373.00 —' })).toBeVisible()
})

test('category and merchant totals distinguish matching names in two groups', () => {
  openReport('2026-12-26')
  const groceries = panel('Spending by category').getAllByRole('listitem')
    .filter(row => row.textContent?.includes('Groceries'))
  expect(groceries).toHaveLength(2)
  expect(groceries[0]).toHaveTextContent('Household')
  expect(groceries[0]).toHaveTextContent('₱2,472.75')
  expect(groceries[1]).toHaveTextContent('Personal')
  expect(groceries[1]).toHaveTextContent('₱552.25')
  const puregold = panel('Spending by merchant').getAllByRole('listitem')
    .filter(row => row.textContent?.includes('Puregold'))
  expect(puregold).toHaveLength(2)
  expect(puregold[0]).toHaveTextContent('Household')
  expect(puregold[0]).toHaveTextContent('₱873.25')
  expect(puregold[1]).toHaveTextContent('Personal')
  expect(puregold[1]).toHaveTextContent('₱324.50')
})

test('a group without expenses explains each empty report panel', () => {
  openReport('2026-12-13')
  for (const name of ['Travel', 'Personal', 'Household']) {
    fireEvent.click(screen.getByRole('checkbox', { name }))
  }
  expect(panel('Spending trend').getByText('No spending to chart for these dates.')).toBeVisible()
  expect(panel('Recent expenses').getByText('No expenses in this period.')).toBeVisible()
  expect(panel('Spending by category').getByText('No expenses in this period.')).toBeVisible()
  expect(panel('Spending by merchant').getByText('No named merchants in this period.')).toBeVisible()
})

test('Groceries opens the matching group’s expenses and reconciles to its category total', () => {
  openReport('2026-12-13')
  const category = () => panel('Spending by category')
  fireEvent.click(category().getByRole('button', { name: /(?=.*Groceries)(?=.*Personal)(?=.*₱552\.25)/ }))
  expect(screen.getByRole('heading', { name: 'Expenses' })).toBeVisible()
  const personal = panel('Expense history')
  const rows = within(personal.getByRole('table')).getAllByRole('row').slice(1)
  expect(rows).toHaveLength(2)
  expect(rows[0]).toHaveTextContent('Fruit and vegetables')
  expect(within(rows[0]).getByRole('cell', { name: '₱227.75' })).toBeVisible()
  expect(rows[1]).toHaveTextContent('Breakfast supplies')
  expect(within(rows[1]).getByRole('cell', { name: '₱324.50' })).toBeVisible()
  expect(personal.getByText('₱552.25')).toBeVisible()

  fireEvent.click(screen.getByRole('button', { name: 'Back to Overview' }))
  fireEvent.click(category().getByRole('button', { name: /(?=.*Groceries)(?=.*Household)(?=.*₱1,599\.50)/ }))
  const household = panel('Expense history')
  expect(household.getByText('Weekly groceries')).toBeVisible()
  expect(household.queryByText('Pantry restock')).toBeNull()
  expect(household.queryByText('Breakfast supplies')).toBeNull()
})

test('returning from a previous month’s category restores the report month and included groups', () => {
  openReport('2026-12-13')
  fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-11' } })
  fireEvent.click(panel('Spending by category').getByRole('button', {
    name: /(?=.*Groceries)(?=.*Household)(?=.*₱1,425\.25)/,
  }))
  const history = panel('Expense history')
  expect(history.getByText('Household groceries')).toBeVisible()
  expect(history.queryByText('Weekly groceries')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Back to Overview' }))
  expect(screen.getByRole('heading', { name: 'Overview' })).toBeVisible()
  expect(screen.getByLabelText('Month')).toHaveValue('2026-11')
  const included = panel('Included expense groups')
  expect(included.getByText('Personal')).toBeVisible()
  expect(included.getByText('Household')).toBeVisible()
  expect(included.queryByText('Travel')).toBeNull()
  expect(panel('Spent in November 2026').getByText('₱3,986.25')).toBeVisible()
})
