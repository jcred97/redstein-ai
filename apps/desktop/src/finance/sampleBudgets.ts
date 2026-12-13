import { useState } from 'react'

const storageKey = 'finance.sampleBudgetOverrides.v1'
export type BudgetOverrides = Record<string, number | null>

function loadOverrides(): BudgetOverrides {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? '{}')
    return Object.fromEntries(Object.entries(saved).filter(([, value]) =>
      value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 2147483647)
    )) as BudgetOverrides
  } catch {
    return {}
  }
}

export function useSampleBudgets() {
  const [overrides, setOverrides] = useState(loadOverrides)

  function save(groupId: string, month: string, target: number | null) {
    const next = { ...overrides, [groupId + ':' + month]: target }
    localStorage.setItem(storageKey, JSON.stringify(next))
    setOverrides(next)
  }

  return { overrides, save }
}
