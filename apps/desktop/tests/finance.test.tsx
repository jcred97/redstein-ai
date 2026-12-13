import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FinanceScreen } from '../src/screens/FinanceScreen'
import { setupDesktop } from './desktop'

const card = (name: string) => screen.getByRole('region', { name })

test('visiting Finance Overview preserves the Ask Redstein draft', async () => {
  const { user } = setupDesktop()
  const rail = within(screen.getByRole('navigation', { name: 'Main navigation' }))
  const composer = () => screen.getByRole('textbox', { name: 'Message Redstein' })
  await user.type(composer(), 'Review my budget')

  await user.click(rail.getByRole('button', { name: 'Finance' }))
  expect(screen.getByRole('heading', { name: 'Overview' })).toBeVisible()
  expect(rail.getByRole('button', { name: 'Finance' })).toHaveAttribute('aria-current', 'page')

  await user.click(rail.getByRole('button', { name: 'Ask Redstein' }))
  expect(composer()).toHaveValue('Review my budget')
})

describe('on December 1 in Manila', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-11-30T16:01:00Z'))
    render(<FinanceScreen />)
  })
  afterEach(() => { vi.useRealTimers() })

  function includeHousehold() {
    fireEvent.click(screen.getByText('1 included'))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Household' }))
  }

  test('the month starts on Manila time and restores the last valid selection on blur', () => {
    const month = screen.getByLabelText('Month')
    expect(month).toHaveValue('2026-12')
    fireEvent.change(month, { target: { value: '2026-10' } })
    expect(month).toHaveValue('2026-10')
    fireEvent.change(month, { target: { value: '' } })
    fireEvent.blur(month)
    expect(month).toHaveValue('2026-10')
  })

  test('spending compares equal periods and omits comparisons for a future month', () => {
    const month = screen.getByLabelText('Month')
    const currentSpending = within(card('Spent this month'))
    expect(currentSpending.getByText('₱324.50')).toBeVisible()
    expect(currentSpending.getByText(/1 expense\b/)).toBeVisible()
    expect(currentSpending.getByText(/Previous period through Nov 1, 2026/)).toBeVisible()
    expect(currentSpending.getByText('₱298.00')).toBeVisible()
    includeHousehold()
    expect(currentSpending.getByText('₱1,924.00')).toBeVisible()
    expect(currentSpending.getByText('₱1,723.25')).toBeVisible()
    fireEvent.change(month, { target: { value: '2026-11' } })
    expect(within(card('Spent in November 2026')).getByText('₱3,986.25')).toBeVisible()
    fireEvent.change(month, { target: { value: '2027-01' } })
    expect(card('Spent in January 2027')).not.toHaveTextContent('Previous period')
  })

  test('budget progress separates groups with a target from unbudgeted spending', () => {
    includeHousehold()
    const budget = card('Budget progress')
    expect(budget).toHaveTextContent('1 of 2 groups budgeted')
    expect(budget).toHaveTextContent('₱324.50 of ₱1,500.00')
    expect(budget).toHaveTextContent('₱1,599.50 unbudgeted spending')
    fireEvent.click(within(budget).getByText('Budgets by group'))
    const rows = within(budget).getAllByRole('listitem')
    expect(rows.find(row => row.textContent?.includes('Personal'))).toHaveTextContent('Target ₱1,500.00')
    expect(rows.find(row => row.textContent?.includes('Household'))).toHaveTextContent('No target')
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-11' } })
    expect(card('Budget progress')).toHaveTextContent('2 of 2 groups budgeted')
  })

  test('upcoming and actionable recurring expenses follow the groups and today’s date', () => {
    expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull()
    includeHousehold()
    const upcoming = card('Upcoming expenses').textContent
    expect(upcoming).toContain('Mobile plan')
    expect(upcoming).toContain('Personal · Dec 1, 2026')
    expect(upcoming).toContain('Internet')
    expect(upcoming).toContain('Household · Dec 4, 2026')
    expect(card('Needs attention')).toHaveTextContent('Run due expenses')
    expect(card('Needs attention')).toHaveTextContent('Check bank and payment settings, then resume')
    fireEvent.change(screen.getByLabelText('Month'), { target: { value: '2026-11' } })
    expect(card('Upcoming expenses').textContent).toBe(upcoming)
  })
})

test('sample groups can be combined, cleared, or selected with zero spending', async () => {
  const user = userEvent.setup()
  render(<FinanceScreen />)
  expect(screen.getByText('Sample data')).toBeVisible()
  const included = () => within(screen.getByRole('region', { name: 'Included expense groups' }))
  expect(included().getByText('Personal')).toBeVisible()
  await user.click(screen.getByText('1 included'))
  const group = (name: string) => screen.getByRole('checkbox', { name })
  await user.click(group('Household'))
  expect(included().getByText('Personal')).toBeVisible()
  expect(included().getByText('Household')).toBeVisible()
  await user.click(group('Personal'))
  await user.click(group('Household'))
  expect(screen.getByRole('heading', { name: 'No expense groups selected' })).toBeVisible()
  await user.click(group('Travel'))
  expect(included().getByText('Travel')).toBeVisible()
  expect(card('Spent this month')).toHaveTextContent('₱0.00')
  expect(card('Spent this month')).toHaveTextContent('0 expenses')
  expect(card('Budget progress')).toHaveTextContent('0 of 1 groups budgeted')
  expect(card('Budget progress')).toHaveTextContent('Set a monthly target')
  expect(card('Upcoming expenses')).toHaveTextContent('No upcoming recurring expenses.')
  expect(screen.queryByRole('region', { name: 'Needs attention' })).toBeNull()
})
