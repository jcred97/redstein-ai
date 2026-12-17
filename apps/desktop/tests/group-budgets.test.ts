import { act, renderHook } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { useSampleBudgets } from '../src/finance/sample/sampleBudgets'
import { getSummary } from '../src/finance/reporting/summary'

const today = '2026-12-14'
const groups = [{ id: 'personal', name: 'Personal' }, { id: 'copy', name: 'Duplicate' }]

afterEach(() => { sessionStorage.clear() })

test('duplication snapshots active targets across months and isolates new groups in the window session', () => {
  const { result } = renderHook(useSampleBudgets)
  act(() => result.current.save('personal', '2026-11', null))
  act(() => result.current.save('personal', '2027-01', 45678))
  const copy = result.current.copyGroup('personal', 'copy', today)!
  expect(result.current.overrides['copy:2026-12']).toBeUndefined()
  sessionStorage.setItem(copy.key, copy.value)
  act(copy.apply)
  expect(result.current.overrides['copy:2026-11']).toBeUndefined()
  expect(result.current.overrides['copy:2027-01']).toBe(45678)
  expect(result.current.overrides['copy:2026-12']).toBe(150000)
  act(() => result.current.save('copy', '2026-12', 10000))
  act(() => result.current.save('personal', '2027-01', 50000))
  const reopened = renderHook(useSampleBudgets)
  const report = getSummary(today, '2026-12', ['personal', 'copy'], reopened.result.current.overrides, [], [], groups)
  expect(report.budget.targetCentavos).toBe(160000)
  expect(report.groups[1]).toMatchObject({ name: 'Duplicate', budgetCentavos: 10000 })
  expect(reopened.result.current.overrides['copy:2027-01']).toBe(45678)
  sessionStorage.clear()
  expect(renderHook(useSampleBudgets).result.current.overrides).toEqual({
    'personal:2026-11': null, 'personal:2027-01': 50000,
  })
})

test('deletion guards default and custom targets and discards removed session targets', () => {
  const { result } = renderHook(useSampleBudgets)
  expect(() => result.current.deleteGroup('personal', today)).toThrow(/budgets/)
  act(() => result.current.save('copy', '2025-01', 2500))
  expect(() => result.current.deleteGroup('copy', today)).toThrow(/budgets/)
  act(() => result.current.save('copy', '2025-01', null))
  const change = result.current.deleteGroup('copy', today)!
  sessionStorage.setItem(change.key, change.value)
  act(change.apply)
  expect(result.current.overrides).toEqual({})
  expect(renderHook(useSampleBudgets).result.current.overrides).toEqual({})
})
