import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { FinanceScreen } from '../src/screens/FinanceScreen'
import { setupDesktop } from './desktop'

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

test('the month starts on Manila time and restores the last valid selection on blur', () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  try {
    vi.setSystemTime(new Date('2026-11-30T16:01:00Z'))
    render(<FinanceScreen />)
    const month = screen.getByLabelText('Month')
    expect(month).toHaveValue('2026-12')
    expect(screen.getByText('₱324.50')).toBeVisible()
    fireEvent.click(screen.getByText('1 included'))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Household' }))
    expect(screen.getByText('₱1,924.00')).toBeVisible()
    fireEvent.change(month, { target: { value: '2026-11' } })
    expect(screen.getByText('₱3,986.25')).toBeVisible()
    fireEvent.change(month, { target: { value: '2026-10' } })
    expect(month).toHaveValue('2026-10')
    fireEvent.change(month, { target: { value: '' } })
    fireEvent.blur(month)
    expect(month).toHaveValue('2026-10')
  } finally {
    vi.useRealTimers()
  }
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
  expect(screen.getByText('₱0.00')).toBeVisible()
})
