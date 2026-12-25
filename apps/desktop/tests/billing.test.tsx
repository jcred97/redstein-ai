import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { calculateSPayLaterSchedule, getSampleBills } from '../src/finance/sample/sampleBilling'
import { getSampleExpenses } from '../src/finance/sample/sampleData'
import { FinanceScreen } from '../src/screens/FinanceScreen'

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const dialog = () => within(screen.getByRole('dialog'))
const change = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } })
const region = (name: string) => screen.getByRole('region', { name })
const bill = (date: string) => screen.getByRole('row', { name: new RegExp('^(Due )?' + date) })

function openBilling(group: string) {
  render(<FinanceScreen />)
  click('Expense Groups')
  click(group)
  click('Billing')
}

function billAction(date: string, name: string) {
  fireEvent.click(within(bill(date)).getByRole('button', { name }))
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-14T04:00:00Z'))
})

afterEach(() => {
  vi.useRealTimers()
  sessionStorage.clear()
})

test('cutoffs, leap dates and installment rounding preserve every centavo', () => {
  const options = { completedOn: '2027-12-25', dueDay: 5, months: 3, amountCentavos: 100000 }
  const schedule = calculateSPayLaterSchedule(options)
  expect(schedule?.map(row => row.dueDate)).toEqual(['2028-02-05', '2028-03-05', '2028-04-05'])
  expect(schedule?.map(row => row.amountCentavos)).toEqual([33334, 33333, 33333])
  expect(schedule?.[2]).toMatchObject({ periodStart: '2028-02-25', periodEnd: '2028-03-24' })
  const earlier = calculateSPayLaterSchedule({ ...options, completedOn: '2027-12-24' })
  expect(earlier?.[0].dueDate).toBe('2028-01-05')
  const leapDay = calculateSPayLaterSchedule({ ...options, dueDay: 15, completedOn: '2028-02-29' })
  expect(leapDay?.[0]).toMatchObject({ periodStart: '2028-02-05', periodEnd: '2028-03-04', dueDate: '2028-03-15' })
})

test('bill details expand independently and an older installment opens its exact expense filters', () => {
  openBilling('Personal')
  const december = bill('Dec 15, 2026')
  expect(december).toHaveTextContent(/SPayLater( billing period)? · Nov 5, 2026 to Dec 4, 2026/)
  expect(within(december).getByRole('button', { name: 'Hide installments (1)' })).toHaveAttribute('aria-expanded', 'true')
  expect(region('Upcoming bills')).toHaveTextContent('Installment 1 of 1')
  billAction('Dec 15, 2026', 'Hide installments (1)')
  expect(screen.queryByRole('button', { name: 'Breakfast supplies' })).toBeNull()
  expect(region('Past scheduled bills')).toHaveTextContent('₱298.00')
  billAction('Nov 15, 2026', 'Show installments (1)')
  click('Breakfast staples')
  const filters = within(screen.getByRole('form', { name: 'Expense history filters' }))
  expect(filters.getByLabelText('Search expenses')).toHaveValue('Breakfast staples')
  expect(filters.getByLabelText('Month')).toHaveValue('2026-11')
  expect(filters.getByLabelText(/^Day/)).toHaveValue('2026-11-01')
  expect(filters.getByLabelText('Category')).toHaveDisplayValue('Groceries')
  expect(filters.getByLabelText('Payment Method')).toHaveDisplayValue('Pay Later')
  expect(filters.getByLabelText('Payment Provider')).toHaveDisplayValue('SPayLater')
  expect(region('Expense history')).toHaveTextContent('1 matching expense · ₱298.00 total')
  click('Clear filters')
  expect(region('Expense history')).toHaveTextContent('3 matching expenses · ₱737.25 total')
})

test.each([
  ['Breakfast supplies', '2026-12', '₱324.50', '2 matching expenses · ₱412.75 total', ['Ride to work', 'Fruit and vegetables']],
  ['Breakfast staples', '2026-11', '₱298.00', '1 matching expense · ₱215.00 total', ['Ride home']],
] as const)('deleting %s opened from Billing immediately shows the other expenses for its month', (title, month, amount, total, remaining) => {
  openBilling('Personal')
  if (month === '2026-11') billAction('Nov 15, 2026', 'Show installments (1)')
  click(title)
  expect(region('Expense history')).toHaveTextContent('1 matching expense · ' + amount + ' total')
  click('Actions for ' + title)
  click('Delete expense: ' + title)
  click('Delete expense')

  const filters = within(screen.getByRole('form', { name: 'Expense history filters' }))
  expect(filters.getByLabelText('Month')).toHaveValue(month)
  expect(filters.getByLabelText('Search expenses')).toHaveValue('')
  const history = region('Expense history')
  expect(history).toHaveTextContent(total)
  for (const name of remaining) expect(history).toHaveTextContent(name)
  expect(history).not.toHaveTextContent(title)
  if (month === '2026-12') expect(filters.queryByRole('button', { name: 'Clear filters' })).toBeNull()
})

test('paid status survives reopening Finance, isolates groups and updates incoming bills only', () => {
  openBilling('Personal')
  billAction('Dec 15, 2026', 'Mark as paid')
  change(screen.getByLabelText('Switch expense group'), 'household')
  expect(bill('Dec 15, 2026')).toHaveTextContent('Unpaid')
  expect(bill('Dec 15, 2026')).toHaveTextContent('₱1,599.50')
  cleanup()
  openBilling('Personal')
  click('Dashboard')
  expect(region('Incoming bills')).not.toHaveTextContent('Dec 15, 2026')
  expect(region('Incoming bills')).toHaveTextContent('Jan 15, 2027')
  expect(region('Monthly budget')).toHaveTextContent('₱737.25')
  click('View billing')
  billAction('Dec 15, 2026', 'Mark as unpaid')
  click('Dashboard')
  expect(region('Incoming bills')).toHaveTextContent('₱324.50')
  expect(region('Monthly budget')).toHaveTextContent('₱737.25')
})

test('finishing a legacy schedule links to the selected expense even when every filter matches another row', () => {
  const legacy = { ...getSampleExpenses('2026-12-14')[0], spayLaterDueDay: undefined, spayLaterMonths: undefined }
  sessionStorage.setItem('finance.sampleExpenses.v1', JSON.stringify([
    legacy, { ...legacy, id: 'other', amountCentavos: 40000 },
  ]))
  openBilling('Personal')
  const list = within(screen.getByRole('list', { name: 'Purchases without a billing schedule' }))
  const selected = list.getAllByRole('listitem').find(item => item.textContent?.includes('₱400.00'))!
  fireEvent.click(within(selected).getByRole('button', { name: /Finish schedule setup/ }))
  change(dialog().getByLabelText('Monthly due day'), '15')
  change(dialog().getByLabelText('Payment term'), '1')
  click('Save changes')
  click('Breakfast supplies')
  expect(region('Expense history')).toHaveTextContent('1 matching expense · ₱400.00 total')
  change(screen.getByLabelText('Category'), '')
  expect(region('Expense history')).toHaveTextContent('2 matching expenses · ₱724.50 total')
})

function addTravelPurchase(amount: string, months: string) {
  openBilling('Travel')
  expect(region('Billing')).toHaveTextContent('No bills yet')
  click('+ New Category')
  change(dialog().getByLabelText('Name'), 'Flights')
  click('Create')
  click('Manage Pay Later providers')
  click('Shopee Not enabled')
  fireEvent.click(dialog().getByLabelText('SPayLater'))
  click('Save changes')
  click('Billing')
  click('Add SPayLater purchase')
  expect(dialog().getByLabelText('Payment Method')).toHaveValue('Pay Later')
  expect(dialog().getByLabelText('Payment Provider')).toHaveValue('SPayLater')
  change(dialog().getByLabelText('Title'), 'Plane ticket')
  change(dialog().getByLabelText(/^Amount/), amount)
  change(dialog().getByLabelText('Monthly due day'), '5')
  change(dialog().getByLabelText('Payment term'), months)
  click('Save expense')
}

test('a one-centavo purchase over twelve months creates only one payable bill', () => {
  addTravelPurchase('0.01', '12')
  expect(bill('Jan 5, 2027')).toHaveTextContent('₱0.01')
  expect(within(region('Upcoming bills')).getAllByRole('button', { name: 'Mark as paid' })).toHaveLength(1)
  click('Expenses')
  expect(region('Expense history')).toHaveTextContent('1 matching expense · ₱0.01 total')
})

test('twelve-month bills allocate every centavo without zero-value installments', () => {
  const purchase = { ...getSampleExpenses('2026-12-14')[0], spayLaterMonths: 12 }
  function payments(amountCentavos: number) {
    return getSampleBills([{ ...purchase, amountCentavos }], []).map(bill => bill.totalCentavos)
  }
  expect(payments(1)).toEqual([1])
  expect(payments(12)).toEqual(Array(12).fill(1))
  expect(payments(13)).toEqual([2, ...Array(11).fill(1)])

  const tiny = { ...purchase, id: 'tiny', amountCentavos: 1 }
  const regular = { ...purchase, amountCentavos: 12 }
  const [first, second] = getSampleBills([tiny, regular], [])
  expect(first.totalCentavos).toBe(2)
  expect(second.installments).toEqual([{ expense: regular, installmentNumber: 2, amountCentavos: 1 }])
})

test('a first purchase from empty Billing splits across three bills without tripling spending', () => {
  addTravelPurchase('1000', '3')
  expect(bill('Jan 5, 2027')).toHaveTextContent('₱333.34')
  expect(bill('Feb 5, 2027')).toHaveTextContent('₱333.33')
  expect(bill('Mar 5, 2027')).toHaveTextContent('₱333.33')
  billAction('Mar 5, 2027', 'Show installments (1)')
  expect(region('Upcoming bills')).toHaveTextContent('Installment 3 of 3')
  click('Expenses')
  expect(region('Expense history')).toHaveTextContent('1 matching expense · ₱1,000.00 total')
})

test('editing a purchase reuses its paid bill and moving it to another period merges the totals', () => {
  openBilling('Personal')
  billAction('Dec 15, 2026', 'Mark as paid')
  function editBreakfast() {
    click('Expenses')
    click('Actions for Breakfast supplies')
    click('Edit expense: Breakfast supplies')
  }
  editBreakfast()
  change(dialog().getByLabelText(/^Amount/), '350')
  click('Save changes')
  click('Billing')
  expect(bill('Dec 15, 2026')).toHaveTextContent('₱350.00')
  expect(bill('Dec 15, 2026')).toHaveTextContent('Mark as unpaid')
  editBreakfast()
  change(dialog().getByLabelText(/^Order completed on/), '2026-12-05')
  click('Save changes')
  click('Billing')
  expect(screen.queryByRole('rowheader', { name: /Dec 15, 2026/ })).toBeNull()
  expect(bill('Jan 15, 2027')).toHaveTextContent('₱577.75')
  expect(bill('Jan 15, 2027')).toHaveTextContent('Hide installments (2)')
  editBreakfast()
  change(dialog().getByLabelText(/^Order completed on/), '')
  click('Save changes')
  click('Billing')
  expect(bill('Dec 15, 2026')).toHaveTextContent('Unpaid')
  expect(bill('Jan 15, 2027')).toHaveTextContent('₱227.75')
})
