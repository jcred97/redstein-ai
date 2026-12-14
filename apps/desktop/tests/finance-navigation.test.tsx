import { fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FinanceScreen } from '../src/screens/FinanceScreen'

const workspaceNav = () => within(screen.getByRole('navigation', { name: 'Finance navigation' }))
const included = () => within(screen.getByRole('region', { name: 'Included expense groups' }))

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-13T04:00:00Z'))
  render(<FinanceScreen />)
})

afterEach(() => { vi.useRealTimers() })

test('switching groups keeps the dashboard month independent of Overview', () => {
  fireEvent.click(workspaceNav().getByRole('button', { name: 'Expense Groups' }))
  fireEvent.click(screen.getByRole('button', { name: 'Personal' }))
  fireEvent.click(screen.getByRole('button', { name: 'Previous month' }))
  const switcher = screen.getByRole('combobox', { name: 'Switch expense group' })
  fireEvent.change(switcher, { target: { value: 'household' } })
  expect(screen.getByRole('navigation', { name: 'Dashboard month' })).toHaveTextContent('November 2026')
  expect(screen.getByRole('region', { name: 'Monthly budget' })).toHaveTextContent('₱3,473.25')
  fireEvent.click(screen.getByRole('button', { name: 'View expenses' }))
  expect(screen.getByRole('region', { name: 'Expense history' })).toHaveTextContent('Household groceries')
  fireEvent.change(switcher, { target: { value: '' } })
  expect(screen.getByRole('heading', { name: 'All Expense Groups' })).toBeVisible()
  fireEvent.click(workspaceNav().getByRole('button', { name: 'Overview' }))
  expect(screen.getByLabelText('Month')).toHaveValue('2026-12')
})

test('Overview links focus the matching recurring schedule and preserve the selected report', () => {
  fireEvent.click(screen.getByText('1 included'))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Household' }))
  fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-11' } })
  for (const title of ['Internet', 'Water bill', 'Home insurance']) {
    const link = screen.getByRole('button', { name: new RegExp(title) })
    fireEvent.click(link)
    expect(screen.getByRole('combobox', { name: 'Switch expense group' })).toHaveDisplayValue('Household')
    expect(screen.getByRole('heading', { name: title }).closest('li')).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Back to Overview' }))
    expect(link).toHaveFocus()
    expect(screen.getByLabelText('Month')).toHaveValue('2026-11')
    expect(screen.getByText('2 included')).toBeVisible()
  }
})

test('Expense Groups opens a group dashboard and exposes its six tabs in order', () => {
  expect(workspaceNav().getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
  fireEvent.click(workspaceNav().getByRole('button', { name: 'Expense Groups' }))
  expect(workspaceNav().getByRole('button', { name: 'Expense Groups' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('heading', { name: 'All Expense Groups' })).toBeVisible()
  for (const name of ['Personal', 'Household', 'Travel']) {
    expect(screen.getByRole('button', { name })).toBeVisible()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Travel' }))
  const groupNav = within(screen.getByRole('navigation', { name: 'Expense group views' }))
  expect(groupNav.getByRole('button', { name: 'Dashboard' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByRole('combobox', { name: 'Switch expense group' })).toHaveDisplayValue('Travel')
  const tabs = ['Dashboard', 'Expenses', 'Recurring', 'Billing', 'Categories', 'Payment Provider']
  expect(groupNav.getAllByRole('button')).toEqual(tabs.map(name => groupNav.getByRole('button', { name })))
  fireEvent.click(groupNav.getByRole('button', { name: 'Expenses' }))
  expect(screen.getByRole('button', { name: 'Expenses' })).toHaveAttribute('aria-current', 'page')
  const history = screen.getByRole('region', { name: 'Expense history' })
  expect(history).toHaveTextContent('₱0.00')
  expect(history).toHaveTextContent(/0 matching expenses|no expenses/i)
})

test('an included group opens all its expenses for the report month and restores the Overview filters', () => {
  fireEvent.click(screen.getByText('1 included'))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Household' }))
  fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-11' } })
  fireEvent.click(included().getByRole('button', { name: 'Household' }))
  expect(screen.getByRole('button', { name: 'Expenses' })).toHaveAttribute('aria-current', 'page')
  const history = within(screen.getByRole('region', { name: 'Expense history' }))
  const rows = within(history.getByRole('table')).getAllByRole('row').slice(1)
  expect(rows).toHaveLength(2)
  expect(rows[0]).toHaveTextContent('Electricity bill')
  expect(rows[1]).toHaveTextContent('Household groceries')
  expect(history.getByText('₱3,473.25')).toBeVisible()
  fireEvent.click(screen.getByRole('button', { name: 'Back to Overview' }))
  expect(workspaceNav().getByRole('button', { name: 'Overview' })).toHaveAttribute('aria-current', 'page')
  expect(screen.getByLabelText('Month')).toHaveValue('2026-11')
  expect(included().getByRole('button', { name: 'Personal' })).toBeVisible()
  expect(included().getByRole('button', { name: 'Household' })).toBeVisible()
  expect(included().queryByRole('button', { name: 'Travel' })).toBeNull()
})
