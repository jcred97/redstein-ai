import { useState } from 'react'
import { sampleCategories, type sampleGroups, type SampleCategory, type SampleExpense, type SampleSchedule } from './sampleData'

export type CategoryRow = SampleCategory & { expenseCount: number; recurringExpenseCount: number }

const storageKey = 'finance.sampleCategories.v1'

function loadCategories(expenses: SampleExpense[], schedules: SampleSchedule[]) {
  let categories = [...sampleCategories]
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? 'null')
    if (Array.isArray(saved) && saved.every(row =>
      typeof row?.groupId === 'string' && typeof row.id === 'string' && typeof row.name === 'string' && row.name.trim()
    )) categories = saved
  } catch {
    categories = [...sampleCategories]
  }

  for (const record of [...expenses, ...schedules]) {
    const matches = (row: SampleCategory) => row.groupId === record.groupId && row.id === record.categoryId
    if (categories.some(matches)) continue
    const name = 'categoryName' in record ? record.categoryName : sampleCategories.find(matches)?.name
    if (name) categories.push({ groupId: record.groupId, id: record.categoryId, name })
  }
  return categories
}

export function useSampleCategories(records: SampleExpense[], schedules: SampleSchedule[], groups: typeof sampleGroups) {
  const [categories, setCategories] = useState(() => loadCategories(records, schedules))

  function prepare(next: SampleCategory[]) {
    return { key: storageKey, value: JSON.stringify(next), apply: () => setCategories(next) }
  }

  function prepareCopy(groupId: string, newId: string) {
    const copies = categories.filter(row => row.groupId === groupId).map(row => ({ ...row, groupId: newId }))
    return prepare([...categories, ...copies])
  }

  function prepareDelete(groupId: string) {
    return prepare(categories.filter(row => row.groupId !== groupId))
  }

  function replaceCategories(next: SampleCategory[]) {
    const change = prepare(next)
    sessionStorage.setItem(change.key, change.value)
    change.apply()
  }

  function categoriesFor(groupId: string) {
    const rows = categories.filter(row => row.groupId === groupId)
    return new Map(rows.map(row => [row.id, row.name]))
  }

  function categoryRows(groupId: string): CategoryRow[] {
    return categories.filter(row => row.groupId === groupId).map(category => {
      const matches = (row: { groupId: string; categoryId: string }) =>
        row.groupId === groupId && row.categoryId === category.id
      return {
        ...category,
        expenseCount: records.filter(matches).length,
        recurringExpenseCount: schedules.filter(matches).length,
      }
    })
  }

  function saveCategory(groupId: string, name: string, id?: string) {
    if (!groups.some(group => group.id === groupId)) throw new TypeError('Expense group not found')
    const trimmed = name.trim()
    if (!trimmed) throw new TypeError('Name is required')
    if (trimmed.length > 100) throw new TypeError('Name must be 100 characters or fewer')
    if (id === undefined) {
      replaceCategories([...categories, { groupId, id: crypto.randomUUID(), name: trimmed }])
      return
    }
    const current = categories.find(row => row.groupId === groupId && row.id === id)
    if (!current) throw new TypeError('Category not found in this expense group')
    replaceCategories(categories.map(row => row === current ? { ...row, name: trimmed } : row))
  }

  function deleteCategory(groupId: string, id: string) {
    const category = categoryRows(groupId).find(row => row.id === id)
    if (!category) throw new TypeError('Category not found in this expense group')
    if (category.recurringExpenseCount) throw new TypeError("Move or delete this category's recurring expenses first.")
    if (category.expenseCount) throw new TypeError("Move or delete this category's expenses first.")
    replaceCategories(categories.filter(row => row.groupId !== groupId || row.id !== id))
  }

  const expenses = records.map(record => {
    const category = categories.find(row => row.groupId === record.groupId && row.id === record.categoryId)
    return category && category.name !== record.categoryName ? { ...record, categoryName: category.name } : record
  })

  return { expenses, categoriesFor, categoryRows, saveCategory, deleteCategory, prepareCopy, prepareDelete }
}
