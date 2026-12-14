import { createContext, useContext, useState, type ReactNode } from 'react'
import { frequencies, getSampleExpenses, getSampleSchedules, type SampleExpense, type SampleSchedule } from './sampleData'
import { useSampleCategories } from './sampleCategories'
import { useSampleProviders } from './sampleProviders'
import { scheduleActions, validScheduleDate } from './sampleSchedules'
import { getSampleBills, initialPaidBillIds, scheduleForExpense, type SampleBill } from './sampleBilling'

export type { CategoryRow } from './sampleCategories'

type SampleExpenses = ReturnType<typeof useSampleCategories> & ReturnType<typeof useSampleProviders> &
  ReturnType<typeof scheduleActions> & {
    saveExpense: (expense: SampleExpense) => void
    deleteExpense: (id: string) => void
    billsFor: (groupId: string) => SampleBill[]
    setBillPaid: (groupId: string, id: string, paid: boolean) => void
  }

const ExpenseContext = createContext<SampleExpenses | null>(null)
const storageKey = 'finance.sampleExpenses.v2'

type SampleRecords = { expenses: SampleExpense[]; schedules: SampleSchedule[]; paidBillIds: string[] }

function loadRecords(today: string): SampleRecords {
  const defaults = {
    expenses: getSampleExpenses(today), schedules: getSampleSchedules(today), paidBillIds: initialPaidBillIds(today),
  }
  try {
    const saved = sessionStorage.getItem(storageKey) ?? sessionStorage.getItem('finance.sampleExpenses.v1')
    if (saved) {
      const data = JSON.parse(saved)
      const rows = Array.isArray(data) ? data : data.expenses
      const schedules = Array.isArray(data) ? defaults.schedules : data.schedules
      if (!Array.isArray(schedules) || !schedules.every(rule =>
        ['id', 'groupId', 'categoryId', 'title', 'paymentMethod', 'paymentProvider']
          .every(key => typeof rule?.[key] === 'string') &&
        validScheduleDate(rule.startDate) && validScheduleDate(rule.nextDueDate) &&
        (rule.endDate === null || validScheduleDate(rule.endDate)) &&
        (rule.lastPosted === undefined || validScheduleDate(rule.lastPosted)) &&
        frequencies.includes(rule.frequency) && ['ACTIVE', 'PAUSED', 'NEEDS_ATTENTION'].includes(rule.status) &&
        Number.isSafeInteger(rule.amountCentavos) && rule.amountCentavos > 0
      )) return defaults
      if (Array.isArray(rows) && rows.every(row =>
        ['id', 'groupId', 'date', 'title', 'merchant', 'categoryName', 'categoryId', 'paymentMethod', 'paymentProvider']
          .every(key => typeof row?.[key] === 'string') &&
        (row.time === undefined || typeof row.time === 'string') &&
        Number.isSafeInteger(row.amountCentavos) && row.amountCentavos > 0
      )) {
        const paidBillIds = Array.isArray(data.paidBillIds) && data.paidBillIds.every((id: unknown) => typeof id === 'string')
          ? data.paidBillIds : defaults.paidBillIds
        return { expenses: rows, schedules, paidBillIds }
      }
    }
  } catch {
    return defaults
  }
  return defaults
}

export function SampleExpensesProvider({ today, children }: { today: string; children: ReactNode }) {
  const [records, setRecords] = useState(() => loadRecords(today))
  const categories = useSampleCategories(records.expenses, records.schedules)
  const providers = useSampleProviders()
  const { expenses } = categories
  const bills = getSampleBills(expenses, records.paidBillIds)

  function persist(next: SampleRecords) {
    sessionStorage.setItem(storageKey, JSON.stringify(next))
    setRecords(next)
  }

  function save(expenses: SampleExpense[], schedules = records.schedules) {
    const previous = bills.filter(bill => bill.paid).map(bill => bill.id)
    const paidBillIds = getSampleBills(expenses, previous).filter(bill => bill.paid).map(bill => bill.id)
    persist({ expenses, schedules, paidBillIds })
  }

  function billsFor(groupId: string) {
    return bills.filter(bill => bill.groupId === groupId)
  }

  function setBillPaid(groupId: string, id: string, paid: boolean) {
    if (!billsFor(groupId).some(bill => bill.id === id)) throw new TypeError('This bill is unavailable.')
    const paidBillIds = bills.filter(bill => bill.id === id ? paid : bill.paid).map(bill => bill.id)
    persist({ ...records, paidBillIds })
  }

  const recurring = scheduleActions({
    today, expenses, schedules: records.schedules, categoriesFor: categories.categoriesFor,
    providersFor: providers.providersFor, save,
  })

  function saveExpense(expense: SampleExpense) {
    if (!categories.categoriesFor(expense.groupId).has(expense.categoryId)) {
      throw new TypeError('Category not found in this expense group')
    }
    const existing = expenses.find(row => row.id === expense.id)
    const { groupId, paymentMethod, paymentProvider } = expense
    const unchanged = existing?.groupId === groupId && existing.paymentMethod === paymentMethod &&
      existing.paymentProvider === paymentProvider
    if (!unchanged && (paymentMethod === 'Pay Later' || paymentProvider) &&
      !providers.providersFor(groupId, paymentMethod).includes(paymentProvider)) {
      throw new TypeError('Choose an enabled provider for this payment method.')
    }
    if (paymentProvider === 'SPayLater' && !scheduleForExpense(expense)) {
      throw new TypeError('Choose a valid SPayLater schedule.')
    }
    save(existing
      ? expenses.map(row => row.id === expense.id ? { ...expense, recurringExpenseId: row.recurringExpenseId } : row)
      : [expense, ...expenses])
  }

  function deleteExpense(id: string) {
    save(expenses.filter(row => row.id !== id))
  }

  return (
    <ExpenseContext.Provider value={{
      ...categories, ...providers, ...recurring, saveExpense, deleteExpense, billsFor, setBillPaid,
    }}>
      {children}
    </ExpenseContext.Provider>
  )
}

export function useSampleExpenses() {
  const value = useContext(ExpenseContext)
  if (!value) throw new Error('Sample expenses require a SampleExpensesProvider')
  return value
}
