import { createContext, useContext, useState, type ReactNode } from 'react'
import { getSampleExpenses, type SampleExpense } from './sampleData'

type SampleExpenses = {
  expenses: SampleExpense[]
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
  const [expenses, setExpenses] = useState(() => loadExpenses(today))

  function replaceExpenses(next: SampleExpense[]) {
    sessionStorage.setItem(storageKey, JSON.stringify(next))
    setExpenses(next)
  }

  function saveExpense(expense: SampleExpense) {
    const exists = expenses.some(row => row.id === expense.id)
    replaceExpenses(exists
      ? expenses.map(row => row.id === expense.id ? expense : row)
      : [expense, ...expenses])
  }

  function deleteExpense(id: string) {
    replaceExpenses(expenses.filter(row => row.id !== id))
  }

  return (
    <ExpenseContext.Provider value={{ expenses, saveExpense, deleteExpense }}>
      {children}
    </ExpenseContext.Provider>
  )
}

export function useSampleExpenses() {
  const value = useContext(ExpenseContext)
  if (!value) throw new Error('Sample expenses require a SampleExpensesProvider')
  return value
}
