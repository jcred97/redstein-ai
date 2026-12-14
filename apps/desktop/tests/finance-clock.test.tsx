import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { FinanceScreen } from '../src/screens/FinanceScreen'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
  vi.setSystemTime(new Date('2026-12-13T15:59:59Z'))
  render(<FinanceScreen />)
  fireEvent.click(screen.getByText('Daily cumulative totals'))
})

afterEach(() => { vi.useRealTimers() })

function reportedDays() {
  return within(screen.getByRole('table')).getAllByRole('row').slice(1)
}

test('the spending trend advances at each Manila midnight while Finance stays open', () => {
  act(() => { vi.advanceTimersByTime(999) })
  expect(reportedDays()).toHaveLength(13)
  const upcoming = screen.getByRole('region', { name: 'Upcoming expenses' })
  expect(upcoming).toHaveTextContent('Mobile plan')
  act(() => { vi.advanceTimersByTime(1) })
  expect(reportedDays()).toHaveLength(14)
  expect(upcoming).not.toHaveTextContent('Mobile plan')
  expect(screen.getByRole('region', { name: 'Needs attention' })).toHaveTextContent('Mobile plan')
  act(() => { vi.advanceTimersByTime(24 * 60 * 60 * 1000) })
  expect(reportedDays()).toHaveLength(15)
})

test('returning to Finance catches up after sleep and reschedules the next midnight', () => {
  vi.setSystemTime(new Date('2026-12-16T15:59:58Z'))
  fireEvent.focus(window)
  expect(reportedDays()).toHaveLength(16)
  act(() => { vi.advanceTimersByTime(2_000) })
  expect(reportedDays()).toHaveLength(17)
})
