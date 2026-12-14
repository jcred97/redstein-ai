import { createContext, useContext, useState, type ReactNode } from 'react'
import { getSampleExpenses, type SampleExpense } from './sampleData'
import { useSampleCategories } from './sampleCategories'
import { useSampleProviders } from './sampleProviders'

export type { CategoryRow } from './sampleCategories'

type SampleExpenses = ReturnType<typeof useSampleCategories> & ReturnType<typeof useSampleProviders> & {
  saveExpense: (expense: SampleExpense) => void
  deleteExpense: (id: string) => void
}

const ExpenseContext = createContext<SampleExpenses | null>(null)
const storageKey = 'finance.sampleExpenses.v1'

function loadExpenses(today: string): SampleExpense[] {
  try {
    const saved = sessionStorage.getItem(storageKey)
    if (saved) {
      const rows = JSON.parse(saved)
      if (Array.isArray(rows) && rows.every(row =>
        ['id', 'groupId', 'date', 'title', 'merchant', 'categoryName', 'categoryId', 'paymentMethod', 'paymentProvider']
          .every(key => typeof row?.[key] === 'string') &&
        (row.time === undefined || typeof row.time === 'string') &&
        Number.isSafeInteger(row.amountCentavos) && row.amountCentavos > 0
      )) return rows
    }
  } catch {
    return getSampleExpenses(today)
  }
  return getSampleExpenses(today)
}

export function SampleExpensesProvider({ today, children }: { today: string; children: ReactNode }) {
  const [records, setExpenses] = useState(() => loadExpenses(today))
  const categories = useSampleCategories(records, today)
  const providers = useSampleProviders()
  const { expenses } = categories

  function replaceExpenses(next: SampleExpense[]) {
    sessionStorage.setItem(storageKey, JSON.stringify(next))
    setExpenses(next)
  }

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
    replaceExpenses(existing
      ? expenses.map(row => row.id === expense.id ? expense : row)
      : [expense, ...expenses])
  }

  function deleteExpense(id: string) {
    replaceExpenses(expenses.filter(row => row.id !== id))
  }

  return (
    <ExpenseContext.Provider value={{ ...categories, ...providers, saveExpense, deleteExpense }}>
      {children}
    </ExpenseContext.Provider>
  )
}

export function useSampleExpenses() {
  const value = useContext(ExpenseContext)
  if (!value) throw new Error('Sample expenses require a SampleExpensesProvider')
  return value
}
