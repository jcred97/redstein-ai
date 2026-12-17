import { useState } from 'react'
import { getSampleBudgets, sampleGroups } from './sampleData'

const storageKey = 'finance.sampleBudgetOverrides.v1'
export type BudgetOverrides = Record<string, number | null>

function loadOverrides(session: boolean): BudgetOverrides {
  try {
    const storage = session ? sessionStorage : localStorage
    const saved = JSON.parse(storage.getItem(storageKey) ?? '{}')
    return Object.fromEntries(Object.entries(saved).filter(([, value]) =>
      value === null || (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= 2147483647)
    )) as BudgetOverrides
  } catch {
    return {}
  }
}

export function effectiveBudgets(today: string, overrides: BudgetOverrides): BudgetOverrides {
  const defaults = getSampleBudgets(today).map(row => [row.groupId + ':' + row.month, row.targetCentavos])
  return { ...Object.fromEntries(defaults), ...overrides }
}

export function useSampleBudgets() {
  const [defaults, setDefaults] = useState(() => loadOverrides(false))
  const [session, setSession] = useState(() => loadOverrides(true))
  const overrides = { ...defaults, ...session }

  function save(groupId: string, month: string, target: number | null) {
    const original = sampleGroups.some(group => group.id === groupId)
    const storage = original ? localStorage : sessionStorage
    const setOverrides = original ? setDefaults : setSession
    const next = { ...(original ? defaults : session), [groupId + ':' + month]: target }
    storage.setItem(storageKey, JSON.stringify(next))
    setOverrides(next)
  }

  function sessionChange(next: BudgetOverrides) {
    return { key: storageKey, value: JSON.stringify(next), apply: () => setSession(next) }
  }

  function targets(groupId: string, today: string) {
    return Object.entries(effectiveBudgets(today, overrides))
      .filter(([key, value]) => key.startsWith(groupId + ':') && value !== null)
  }

  function copyGroup(groupId: string, newId: string, today: string) {
    const entries = targets(groupId, today)
    if (!entries.length) return
    const next = { ...session }
    for (const [key, value] of entries) next[newId + key.slice(groupId.length)] = value
    return sessionChange(next)
  }

  function deleteGroup(groupId: string, today: string) {
    if (targets(groupId, today).length) {
      throw new TypeError("Remove this expense group's categories and budgets before deleting it.")
    }
    const remaining = Object.entries(session).filter(([key]) => !key.startsWith(groupId + ':'))
    if (remaining.length !== Object.keys(session).length) return sessionChange(Object.fromEntries(remaining))
  }

  return { overrides, save, copyGroup, deleteGroup }
}
