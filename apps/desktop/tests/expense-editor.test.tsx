import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FinanceScreen } from '../src/screens/FinanceScreen'

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const dialog = () => within(screen.getByRole('dialog'))
const history = () => screen.getByRole('region', { name: 'Expense history' })
const change = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })

function openAction(action: 'Edit' | 'Delete', title: string) {
  click(`Actions for ${title}`)
  click(`${action} expense: ${title}`)
}

function checkReports(total: string) {
  click('Dashboard')
  expect(screen.getByRole('region', { name: 'Monthly budget' })).toHaveTextContent(total)
  click('Overview')
  expect(screen.getByRole('region', { name: 'Spent this month' })).toHaveTextContent(total)
}

function openPersonalExpenses() {
  click('Expense Groups')
  click('Personal')
  click('Expenses')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-13T16:01:00Z'))
  render(<FinanceScreen />)
  openPersonalExpenses()
})

afterEach(() => {
  vi.useRealTimers()
  sessionStorage.clear()
})

test('adding, editing and deleting an expense reconciles history, Dashboard and Overview', () => {
  click('+ New Expense')
  expect(dialog().getByLabelText(/^Date/)).toHaveValue('2026-12-14')
  change(dialog().getByLabelText('Title'), 'Lunch')
  change(dialog().getByLabelText(/^Merchant/), 'Market')
  change(dialog().getByLabelText(/^Amount/), '50.05')
  click('Save expense')
  expect(history()).toHaveTextContent('4 matching expenses · ₱787.30 total')
  expect(within(history()).getByRole('row', { name: /Lunch/ })).toHaveTextContent('₱50.05')
  checkReports('₱787.30')

  openPersonalExpenses()
  openAction('Edit', 'Lunch')
  expect(dialog().getByLabelText(/^Merchant/)).toHaveValue('Market')
  change(dialog().getByLabelText(/^Amount/), '72.75')
  click('Save changes')
  expect(history()).toHaveTextContent('4 matching expenses · ₱810.00 total')
  change(screen.getByLabelText('Switch expense group'), 'household')
  expect(history()).not.toHaveTextContent('Lunch')
  expect(history()).toHaveTextContent('3 matching expenses · ₱4,635.75 total')
  change(screen.getByLabelText('Switch expense group'), 'personal')
  checkReports('₱810.00')

  openPersonalExpenses()
  click('Grouped by day')
  openAction('Delete', 'Lunch')
  click('Cancel')
  expect(history()).toHaveTextContent('₱810.00')
  openAction('Delete', 'Lunch')
  click('Delete expense')
  expect(history()).not.toHaveTextContent('Lunch')
  expect(history()).toHaveTextContent('₱737.25')
  checkReports('₱737.25')
})

test('invalid amounts and canceled edits leave the existing expense unchanged', () => {
  openAction('Edit', 'Ride to work')
  change(dialog().getByLabelText('Title'), 'Taxi')
  for (const value of ['0', '1.005']) {
    change(dialog().getByLabelText(/^Amount/), value)
    click('Save changes')
    expect(dialog().getByRole('alert')).toBeVisible()
  }
  click('Cancel')
  expect(history()).toHaveTextContent('3 matching expenses · ₱737.25 total')
  expect(history()).not.toHaveTextContent('Taxi')
  expect(within(history()).getByRole('row', { name: /Ride to work/ })).toHaveTextContent('₱185.00')
})

test('moving an expense between categories updates filtered history without changing total spending', () => {
  const category = screen.getByRole('combobox', { name: 'Category' })
  change(category, 'transport')
  openAction('Edit', 'Ride to work')
  change(dialog().getByLabelText('Category'), 'groceries')
  click('Save changes')
  expect(history()).toHaveTextContent('No expenses match these filters')
  change(category, 'groceries')
  expect(history()).toHaveTextContent('3 matching expenses · ₱737.25 total')
  click('Dashboard')
  const breakdown = screen.getByRole('region', { name: 'Spending by category' })
  expect(within(breakdown).getByRole('button', { name: /Groceries/ })).toHaveTextContent('₱737.25')
  expect(breakdown).not.toHaveTextContent('Transport')
})

test('dashboard entries survive leaving Finance and returning in the same session', () => {
  click('Dashboard')
  click('+ New Expense')
  change(dialog().getByLabelText('Title'), 'Fare')
  change(dialog().getByLabelText(/^Time/), '13:05')
  change(dialog().getByLabelText(/^Amount/), '20.01')
  change(dialog().getByLabelText('Category'), 'transport')
  click('Save expense')
  expect(screen.getByRole('region', { name: 'Monthly budget' })).toHaveTextContent('₱757.26')
  cleanup()
  render(<FinanceScreen />)
  openPersonalExpenses()
  expect(history()).toHaveTextContent('4 matching expenses · ₱757.26 total')
  expect(within(history()).getByRole('row', { name: /Fare/ })).toHaveTextContent('1:05 PM')
})

test('a group without categories explains why expense entry is unavailable', () => {
  change(screen.getByLabelText('Switch expense group'), 'travel')
  expect(screen.getByRole('button', { name: '+ New Expense' })).toBeDisabled()
  expect(screen.getByText('Create a category first.')).toBeVisible()
})

test('Pay Later requires a provider and previews the first installment across the cutoff', () => {
  openAction('Edit', 'Ride to work')
  change(dialog().getByLabelText('Payment Method'), 'Pay Later')
  expect(dialog().getByRole('button', { name: 'Save changes' })).toBeDisabled()
  change(dialog().getByLabelText('Payment Provider'), 'SPayLater')
  change(dialog().getByLabelText('Monthly due day'), '5')
  change(dialog().getByLabelText('Payment term'), '3')
  expect(dialog().getByRole('status')).toHaveTextContent('₱61.67 due Jan 5, 2027')
  change(dialog().getByLabelText(/^Order completed on/), '2026-12-25')
  expect(dialog().getByRole('status')).toHaveTextContent('₱61.67 due Feb 5, 2027')
  click('Save changes')
  openAction('Edit', 'Ride to work')
  expect(dialog().getByRole('status')).toHaveTextContent('₱61.67 due Feb 5, 2027')
  change(dialog().getByLabelText('Payment Method'), 'Cash')
  expect(dialog().getByLabelText('Payment Provider')).toHaveValue('')
  expect(dialog().queryByRole('status')).toBeNull()
})
