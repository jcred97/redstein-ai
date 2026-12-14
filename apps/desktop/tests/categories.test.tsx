import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FinanceScreen } from '../src/screens/FinanceScreen'

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const dialog = () => within(screen.getByRole('dialog'))
const change = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })
const region = (name: string) => screen.getByRole('region', { name })

function openCategories(group: string) {
  click('Expense Groups')
  click(group)
  click('Categories')
}

function createCategory(name: string) {
  click('+ New Category')
  change(dialog().getByLabelText('Name'), name)
  click('Create')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-14T04:00:00Z'))
  render(<FinanceScreen />)
})

afterEach(() => {
  vi.useRealTimers()
  sessionStorage.clear()
})

test('an empty category requires a name and confirmation before deletion', () => {
  openCategories('Travel')
  createCategory('   ')
  expect(dialog().getByRole('alert')).toHaveTextContent('Name is required')
  expect(dialog().getByLabelText('Name')).toHaveAttribute('maxlength', '100')
  change(dialog().getByLabelText('Name'), '  Flights  ')
  click('Create')
  click('Delete category: Flights')
  click('Cancel')
  click('Delete category: Flights')
  click('Delete category')
  expect(screen.queryByRole('button', { name: 'Rename category: Flights' })).toBeNull()
  click('Expenses')
  expect(screen.getByRole('button', { name: '+ New Expense' })).toBeDisabled()
})

test('the first category enables expense entry and becomes protected when used', () => {
  openCategories('Travel')
  createCategory('Lodging')
  click('Dashboard')
  click('+ New Expense')
  expect(dialog().getByLabelText('Category')).toHaveDisplayValue('Lodging')
  change(dialog().getByLabelText('Title'), 'Hotel')
  change(dialog().getByLabelText(/^Amount/), '800.25')
  click('Save expense')
  expect(region('Spending by category')).toHaveTextContent('₱800.25')
  click('Categories')
  expect(screen.queryByRole('button', { name: 'Delete category: Lodging' })).toBeNull()
  expect(screen.getByText(/Move or delete its expenses first/)).toBeVisible()
  change(screen.getByLabelText('Switch expense group'), 'personal')
  expect(screen.queryByRole('button', { name: 'Rename category: Lodging' })).toBeNull()
})

test('expenses and recurring schedules each prevent category deletion', () => {
  openCategories('Personal')
  const row = (category: string) => screen.getByRole('button', { name: 'Rename category: ' + category }).closest('li')
  expect(row('Groceries')).toHaveTextContent('Move or delete its expenses first')
  expect(row('Utilities')).toHaveTextContent('Move or delete its recurring expenses first')
  expect(screen.queryByRole('button', { name: 'Delete category: Groceries' })).toBeNull()
  expect(screen.queryByRole('button', { name: 'Delete category: Utilities' })).toBeNull()
})

test('deleting an unused category leaves its same-named counterpart and expenses intact', () => {
  openCategories('Personal')
  createCategory('Groceries')
  expect(screen.getAllByRole('button', { name: 'Rename category: Groceries' })).toHaveLength(2)
  click('Delete category: Groceries')
  click('Delete category')
  expect(screen.getByRole('button', { name: 'Rename category: Groceries' })).toBeVisible()
  click('Dashboard')
  expect(within(region('Spending by category')).getByRole('button', { name: /Groceries/ })).toHaveTextContent('₱552.25')
})

test('a rename survives reopening Finance, keeps budgets intact and affects only the selected group', () => {
  openCategories('Personal')
  click('Rename category: Groceries')
  change(dialog().getByLabelText('Name'), 'Food')
  click('Save name')
  change(screen.getByLabelText('Switch expense group'), 'household')
  expect(screen.getByRole('button', { name: 'Rename category: Groceries' })).toBeVisible()
  expect(screen.queryByRole('button', { name: 'Rename category: Food' })).toBeNull()

  cleanup()
  render(<FinanceScreen />)
  expect(region('Budget progress')).toHaveTextContent('₱737.25 of ₱1,500.00')
  const food = within(region('Spending by category')).getByRole('button', { name: /Food/ })
  expect(food).toHaveTextContent('₱552.25')
  fireEvent.click(food)
  expect(screen.getByRole('combobox', { name: 'Category' })).toHaveDisplayValue('Food')
  expect(region('Expense history')).toHaveTextContent('2 matching expenses · ₱552.25 total')
  click('Dashboard')
  expect(region('Monthly budget')).toHaveTextContent('₱737.25')
  expect(region('Monthly budget')).toHaveTextContent('₱1,500.00')
  expect(within(region('Spending by category')).getByRole('button', { name: /Food/ })).toHaveTextContent('₱552.25')
})
