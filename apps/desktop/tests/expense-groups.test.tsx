import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { SampleExpensesProvider, useSampleExpenses } from '../src/finance/sample/sampleExpenses'
import { FinanceScreen } from '../src/screens/FinanceScreen'

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const switcher = () => screen.getByRole('combobox', { name: 'Switch expense group' })
const dialog = () => within(screen.getByRole('dialog'))
const nameGroup = (name: string) => fireEvent.change(dialog().getByLabelText('Name'), { target: { value: name } })

function openList() {
  render(<FinanceScreen />)
  click('Expense Groups')
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-14T04:00:00Z'))
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
  sessionStorage.clear()
})

test('create, rename and delete update the switcher and selected Overview groups', () => {
  openList()
  click('+ New Expense Group')
  nameGroup('   ')
  click('Create')
  expect(dialog().getByRole('alert')).toHaveTextContent('Name is required')
  nameGroup('  School  ')
  click('Create')
  expect(within(switcher()).getByRole('option', { name: 'School' })).toBeInTheDocument()
  click('Overview')
  fireEvent.click(screen.getByText('1 included'))
  fireEvent.click(screen.getByRole('checkbox', { name: 'School' }))
  click('Expense Groups')
  click('School')
  expect(screen.getByRole('button', { name: '+ New Expense' })).toBeDisabled()
  click('Settings')
  click('Edit Name')
  nameGroup('Tuition')
  click('Save name')
  expect(switcher()).toHaveDisplayValue('Tuition')
  click('Overview')
  expect(screen.getByRole('region', { name: 'Included expense groups' })).toHaveTextContent('Tuition')
  click('Expense Groups')
  click('Settings for Tuition')
  click('Delete Expense Group')
  click('Cancel')
  click('Settings for Tuition')
  click('Delete Expense Group')
  click('Delete group')
  expect(switcher()).not.toHaveTextContent('Tuition')
  click('Overview')
  expect(screen.getByText('1 included')).toBeVisible()
  expect(screen.queryByRole('checkbox', { name: 'Tuition' })).toBeNull()
  cleanup()
  openList()
  expect(switcher()).not.toHaveTextContent('Tuition')
})

test('protected groups stay intact and duplicate spending appears only when selected', () => {
  openList()
  click('Settings for Personal')
  click('Delete Expense Group')
  click('Delete group')
  expect(dialog().getByRole('alert')).toHaveTextContent('categories and budgets')
  click('Cancel')
  click('Settings for Personal')
  click('Duplicate Expense Group')
  click('Duplicate group')
  expect(switcher()).toHaveDisplayValue('Personal (copy)')
  expect(screen.getByRole('region', { name: 'Monthly budget' })).toHaveTextContent('₱737.25')
  click('Overview')
  const spending = screen.getByRole('region', { name: 'Spent this month' })
  expect(spending).toHaveTextContent('₱737.25')
  fireEvent.click(screen.getByText('1 included'))
  fireEvent.click(screen.getByRole('checkbox', { name: 'Personal (copy)' }))
  expect(spending).toHaveTextContent('₱1,474.50')
})

function records() {
  return renderHook(useSampleExpenses, {
    wrapper: ({ children }) => <SampleExpensesProvider today="2026-12-14">{children}</SampleExpensesProvider>,
  }).result
}

test('copies keep independent purchases, posted history, categories, providers and paid bills after reopening', () => {
  const data = records()
  act(() => { data.current.runDueExpenses('personal') })
  act(() => { data.current.duplicateGroup('personal') })
  const copy = data.current.groups[0].id
  const copied = data.current.expenses.filter(row => row.groupId === copy)
  const original = data.current.expenses.filter(row => row.groupId === 'personal')
  expect(copied).toHaveLength(original.length)
  expect(copied.every(row => !original.some(source => source.id === row.id))).toBe(true)
  expect(copied.find(row => row.title === 'Mobile plan')).toHaveProperty('recurringExpenseId', undefined)
  expect(data.current.schedules.some(row => row.groupId === copy)).toBe(false)
  const paid = data.current.billsFor(copy).find(bill => bill.paid)!
  act(() => data.current.setBillPaid(copy, paid.id, false))
  act(() => data.current.saveCategory(copy, 'Food', 'groceries'))
  act(() => data.current.savePayLater(copy, 'SPayLater', false))
  act(() => data.current.deleteExpense(copied.find(row => row.title === 'Mobile plan')!.id))
  cleanup()
  const restored = records().current
  expect(restored.categoriesFor(copy).get('groceries')).toBe('Food')
  expect(restored.categoriesFor('personal').get('groceries')).toBe('Groceries')
  expect(restored.providersFor(copy, 'Debit card')).toContain('BPI')
  expect(restored.providersFor(copy, 'Pay Later')).not.toContain('SPayLater')
  expect(restored.providersFor('personal', 'Pay Later')).toContain('SPayLater')
  expect(restored.billsFor(copy).some(bill => bill.paid)).toBe(false)
  expect(restored.billsFor('personal').some(bill => bill.paid)).toBe(true)
  expect(restored.expenses.filter(row => row.title === 'Mobile plan').map(row => row.groupId)).toEqual(['personal'])
})

test('original budget edits persist across sessions while copied budgets stay in the current session', () => {
  const data = records()
  act(() => data.current.budgets.save('personal', '2026-12', 200075))
  act(() => { data.current.duplicateGroup('personal') })
  const copy = data.current.groups[0].id
  const key = copy + ':2026-12'
  expect(data.current.budgets.overrides[key]).toBe(200075)
  act(() => data.current.budgets.save(copy, '2026-12', 85000))
  cleanup()
  const reopened = records().current
  expect(reopened.budgets.overrides[key]).toBe(85000)
  expect(reopened.budgets.overrides['personal:2026-12']).toBe(200075)

  cleanup()
  sessionStorage.clear()
  const fresh = records().current
  expect(fresh.groups.some(group => group.id === copy)).toBe(false)
  expect(fresh.budgets.overrides[key]).toBeUndefined()
  expect(fresh.budgets.overrides['personal:2026-12']).toBe(200075)
})

test('a failed copy rolls back settings and leaves no partial group', () => {
  const data = records()
  const setItem = Storage.prototype.setItem
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key, value) {
    if (key === 'finance.sampleExpenses.v2') throw new Error('Storage full')
    setItem.call(this, key, value)
  })
  expect(() => data.current.duplicateGroup('personal')).toThrow('Storage full')
  expect(sessionStorage.length).toBe(0)
  expect(data.current.groups).toHaveLength(3)
})
