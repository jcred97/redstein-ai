import { createContext, useContext, useState, type ReactNode } from 'react'
import { frequencies, getSampleExpenses, getSampleSchedules, sampleGroups, type SampleExpense, type SampleSchedule } from './sampleData'
import { useSampleBudgets } from './sampleBudgets'
import { maxImportRows, type ImportedExpense } from '../expenseImport'
import { useSampleCategories } from './sampleCategories'
import { useSampleProviders } from './sampleProviders'
import { scheduleActions, validScheduleDate } from './sampleSchedules'
import { getSampleBills, initialPaidBillIds, scheduleForExpense, type SampleBill } from './sampleBilling'

export type { CategoryRow } from './sampleCategories'

type GroupChanges = 'prepareCopy' | 'prepareDelete'
type SampleExpenses = Omit<ReturnType<typeof useSampleCategories>, GroupChanges> &
  Omit<ReturnType<typeof useSampleProviders>, GroupChanges> &
  ReturnType<typeof scheduleActions> & {
    groups: typeof sampleGroups
    budgets: ReturnType<typeof useSampleBudgets>
    createGroup: (name: string) => void
    renameGroup: (id: string, name: string) => void
    duplicateGroup: (id: string) => string
    deleteGroup: (id: string) => void
    saveExpense: (expense: SampleExpense) => void
    importExpenses: (groupId: string, categoryId: string, rows: ImportedExpense[]) => void
    deleteExpense: (id: string) => void
    billsFor: (groupId: string) => SampleBill[]
    setBillPaid: (groupId: string, id: string, paid: boolean) => void
  }

const ExpenseContext = createContext<SampleExpenses | null>(null)
const storageKey = 'finance.sampleExpenses.v2'

type SampleRecords = {
  groups: typeof sampleGroups
  expenses: SampleExpense[]
  schedules: SampleSchedule[]
  paidBillIds: string[]
}

type SessionChange = { key: string; value: string; apply: () => void }

function saveTogether(changes: SessionChange[]) {
  const previous = changes.map(change => sessionStorage.getItem(change.key))
  let saved = 0
  try {
    for (const change of changes) {
      sessionStorage.setItem(change.key, change.value)
      saved++
    }
  } catch (error) {
    for (let i = saved - 1; i >= 0; i--) {
      const value = previous[i]
      if (value === null) sessionStorage.removeItem(changes[i].key)
      else sessionStorage.setItem(changes[i].key, value)
    }
    throw error
  }
  for (const change of changes) change.apply()
}

function groupName(value: string) {
  const name = value.trim()
  if (!name) throw new TypeError('Name is required')
  if (name.length > 100) throw new TypeError('Name must be 100 characters or fewer')
  return name
}

function loadRecords(today: string): SampleRecords {
  const defaults = {
    groups: sampleGroups,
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
        const groups = data.groups ?? sampleGroups
        if (!Array.isArray(groups) || !groups.every(group =>
          typeof group?.id === 'string' && group.id && typeof group.name === 'string' && group.name.trim()
        ) || new Set(groups.map(group => group.id)).size !== groups.length) return defaults
        return { groups, expenses: rows, schedules, paidBillIds }
      }
    }
  } catch {
    return defaults
  }
  return defaults
}

export function SampleExpensesProvider({ today, children }: { today: string; children: ReactNode }) {
  const [records, setRecords] = useState(() => loadRecords(today))
  const { groups } = records
  const budgets = useSampleBudgets()
  const { prepareCopy: copyCategories, prepareDelete: removeCategories, ...categories } =
    useSampleCategories(records.expenses, records.schedules, groups)
  const { prepareCopy: copyProviders, prepareDelete: removeProviders, ...providers } = useSampleProviders(groups)
  const { expenses } = categories
  const bills = getSampleBills(expenses, records.paidBillIds)

  function persist(next: SampleRecords, ...settings: (SessionChange | undefined)[]) {
    const changes = settings.filter(change => change !== undefined)
    changes.push({ key: storageKey, value: JSON.stringify(next), apply: () => setRecords(next) })
    saveTogether(changes)
  }

  function findGroup(id: string) {
    const group = groups.find(row => row.id === id)
    if (!group) throw new TypeError('Expense group not found')
    return group
  }

  function createGroup(name: string) {
    const group = { id: crypto.randomUUID(), name: groupName(name) }
    persist({ ...records, groups: [group, ...groups] })
  }

  function renameGroup(id: string, name: string) {
    const updated = { ...findGroup(id), name: groupName(name) }
    persist({ ...records, groups: groups.map(group => group.id === id ? updated : group) })
  }

  function duplicateGroup(id: string) {
    const source = findGroup(id)
    const suffix = ' (copy)'
    const base = source.name.slice(0, 100 - suffix.length).replace(/[\uD800-\uDBFF]$/, '').trimEnd()
    const copy = { id: crypto.randomUUID(), name: base + suffix }
    const purchases = expenses.filter(row => row.groupId === id).map(row => ({
      ...row, groupId: copy.id, id: crypto.randomUUID(), recurringExpenseId: undefined,
    }))
    const paid = billsFor(id).filter(bill => bill.paid).map(bill => copy.id + ':' + bill.dueDate)
    persist({
      ...records, groups: [copy, ...groups], expenses: [...purchases, ...expenses],
      paidBillIds: [...records.paidBillIds, ...paid],
    }, copyCategories(id, copy.id), copyProviders(id, copy.id), budgets.copyGroup(id, copy.id, today))
    return copy.id
  }

  function deleteGroup(id: string) {
    findGroup(id)
    if (categories.categoriesFor(id).size || expenses.some(row => row.groupId === id) ||
      records.schedules.some(row => row.groupId === id)) {
      throw new TypeError("Remove this expense group's categories and budgets before deleting it.")
    }
    persist({
      ...records, groups: groups.filter(group => group.id !== id),
      paidBillIds: records.paidBillIds.filter(key => !key.startsWith(id + ':')),
    }, removeCategories(id), removeProviders(id), budgets.deleteGroup(id, today))
  }

  function save(expenses: SampleExpense[], schedules = records.schedules) {
    const previous = bills.filter(bill => bill.paid).map(bill => bill.id)
    const paidBillIds = getSampleBills(expenses, previous).filter(bill => bill.paid).map(bill => bill.id)
    persist({ groups, expenses, schedules, paidBillIds })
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

  function importExpenses(groupId: string, categoryId: string, rows: ImportedExpense[]) {
    findGroup(groupId)
    const categoryName = categories.categoriesFor(groupId).get(categoryId)
    if (!categoryName) throw new TypeError('Choose a category from this expense group.')
    if (!rows.length || rows.length > maxImportRows) throw new TypeError(`Select 1 to ${maxImportRows} expenses.`)
    const purchases = rows.map(({ title, merchant, amountCentavos, date }): SampleExpense => {
      if (!title.trim() || title.trim().length > 100 || merchant.trim().length > 100 ||
        title.includes('\0') || merchant.includes('\0') || !validScheduleDate(date) ||
        !Number.isSafeInteger(amountCentavos) || amountCentavos < 1 || amountCentavos > 2_147_483_647) {
        throw new TypeError('Review the selected expenses and correct invalid rows before importing.')
      }
      return {
        id: crypto.randomUUID(), groupId, categoryId, categoryName, title: title.trim(), merchant: merchant.trim(),
        date, amountCentavos, paymentMethod: '', paymentProvider: '',
      }
    })
    save([...purchases, ...expenses])
  }

  function deleteExpense(id: string) {
    save(expenses.filter(row => row.id !== id))
  }

  return (
    <ExpenseContext.Provider value={{
      groups, budgets, createGroup, renameGroup, duplicateGroup, deleteGroup,
      ...categories, ...providers, ...recurring, saveExpense, importExpenses, deleteExpense, billsFor, setBillPaid,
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
