import { createContext, useContext, useState, type ReactNode } from 'react'
import { frequencies, getSampleExpenses, getSampleSchedules, type SampleExpense, type SampleSchedule } from './sampleData'
import { useSampleCategories } from './sampleCategories'
import { useSampleProviders } from './sampleProviders'
import { scheduleActions, validScheduleDate } from './sampleSchedules'

export type { CategoryRow } from './sampleCategories'

type SampleExpenses = ReturnType<typeof useSampleCategories> & ReturnType<typeof useSampleProviders> &
  ReturnType<typeof scheduleActions> & {
    saveExpense: (expense: SampleExpense) => void
    deleteExpense: (id: string) => void
  }

const ExpenseContext = createContext<SampleExpenses | null>(null)
const storageKey = 'finance.sampleExpenses.v2'

function loadRecords(today: string): { expenses: SampleExpense[]; schedules: SampleSchedule[] } {
  const defaults = { expenses: getSampleExpenses(today), schedules: getSampleSchedules(today) }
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
      )) return { expenses: rows, schedules }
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

  function save(expenses: SampleExpense[], schedules = records.schedules) {
    const next = { expenses, schedules }
    sessionStorage.setItem(storageKey, JSON.stringify(next))
    setRecords(next)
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
    save(existing
      ? expenses.map(row => row.id === expense.id ? { ...expense, recurringExpenseId: row.recurringExpenseId } : row)
      : [expense, ...expenses])
  }

  function deleteExpense(id: string) {
    save(expenses.filter(row => row.id !== id))
  }

  return (
    <ExpenseContext.Provider value={{ ...categories, ...providers, ...recurring, saveExpense, deleteExpense }}>
      {children}
    </ExpenseContext.Provider>
  )
}

export function useSampleExpenses() {
  const value = useContext(ExpenseContext)
  if (!value) throw new Error('Sample expenses require a SampleExpensesProvider')
  return value
}
