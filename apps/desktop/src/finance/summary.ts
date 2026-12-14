import { getSampleBudgets, newestExpenseFirst, offsetDay, sampleGroups, type SampleExpense, type SampleSchedule } from './sampleData'
import type { BudgetOverrides } from './sampleBudgets'

type ScheduleRow = SampleSchedule & { groupName: string }
type AttentionRow = ScheduleRow & { reason: 'blocked' | 'overdue' }
type SpendingRow = { id: string; groupId: string; groupName: string; name: string; totalCentavos: number }

const summaryLimit = 10

function spendingSeries(throughDay: string, expenses: SampleExpense[]) {
  const dailyCentavos = Array<number>(Number(throughDay.slice(-2))).fill(0)
  for (const expense of expenses) {
    const dayIndex = Number(expense.date.slice(-2)) - 1
    dailyCentavos[dayIndex] += expense.amountCentavos
  }
  for (let index = 1; index < dailyCentavos.length; index++) {
    dailyCentavos[index] += dailyCentavos[index - 1]
  }
  return { month: throughDay.slice(0, 7), throughDay, dailyCentavos, totalCentavos: dailyCentavos[dailyCentavos.length - 1] }
}

function spendingBy(expenses: (SampleExpense & { groupName: string })[], field: 'category' | 'merchant') {
  const rows = new Map<string, SpendingRow>()
  for (const expense of expenses) {
    const name = field === 'category' ? expense.categoryName : expense.merchant.trim()
    if (!name) continue
    const id = field === 'category' ? expense.categoryId : name.toLowerCase()
    const key = `${expense.groupId}:${id}`
    const row = rows.get(key)
    if (row) {
      row.totalCentavos += expense.amountCentavos
      if (name < row.name) row.name = name
    } else {
      rows.set(key, { id, name, groupId: expense.groupId, groupName: expense.groupName, totalCentavos: expense.amountCentavos })
    }
  }
  return [...rows.values()].sort((left, right) =>
    right.totalCentavos - left.totalCentavos || left.name.localeCompare(right.name) ||
    left.groupId.localeCompare(right.groupId) || left.id.localeCompare(right.id)
  ).slice(0, summaryLimit)
}

export function lastDayOfMonth(month: string): string {
  const date = new Date(`${month}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + 1, 0)
  return date.toISOString().slice(0, 10)
}

function sumExpenses(expenses: { amountCentavos: number }[]): number {
  return expenses.reduce((sum, expense) => sum + expense.amountCentavos, 0)
}

export function getSummary(
  today: string, month: string, selectedIds: string[], overrides: BudgetOverrides, sampleExpenses: SampleExpense[],
  schedules: SampleSchedule[],
) {
  const currentMonth = today.slice(0, 7)
  const monthEnd = lastDayOfMonth(month)
  const throughDay = month === currentMonth ? today : monthEnd
  const selectedGroups = sampleGroups.filter(group => selectedIds.includes(group.id))
  const expenses = sampleExpenses.flatMap(expense => {
    const group = selectedGroups.find(group => group.id === expense.groupId)
    return group ? [{ ...expense, groupName: group.name }] : []
  })
  function expensesThrough(day: string) {
    const firstDay = `${day.slice(0, 7)}-01`
    return expenses.filter(expense => firstDay <= expense.date && expense.date <= day)
  }
  const periodExpenses = expensesThrough(throughDay).sort(newestExpenseFirst)
  let comparison = null
  if (month <= currentMonth && month > '0001-01') {
    const previousEnd = offsetDay(`${month}-01`, -1)
    const comparableDay = `${previousEnd.slice(0, 7)}-${today.slice(-2)}`
    const cutoff = month === currentMonth && comparableDay < previousEnd ? comparableDay : previousEnd
    comparison = spendingSeries(cutoff, expensesThrough(cutoff))
  }

  const targets = getSampleBudgets(today).filter(target => target.month === month)
  const groups = selectedGroups.map(group => {
    const key = group.id + ':' + month
    return {
      ...group,
      totalCentavos: sumExpenses(periodExpenses.filter(expense => expense.groupId === group.id)),
      budgetCentavos: key in overrides ? overrides[key] : targets.find(target => target.groupId === group.id)?.targetCentavos ?? null,
    }
  })
  const budget = { groupCount: 0, spentCentavos: 0, targetCentavos: 0, unbudgetedCentavos: 0 }
  for (const group of groups) {
    if (group.budgetCentavos === null) {
      budget.unbudgetedCentavos += group.totalCentavos
    } else {
      budget.groupCount++
      budget.targetCentavos += group.budgetCentavos
      budget.spentCentavos += group.totalCentavos
    }
  }

  const upcoming: ScheduleRow[] = []
  const attention: AttentionRow[] = []
  for (const schedule of schedules) {
    if (schedule.status === 'PAUSED' || (schedule.endDate && schedule.nextDueDate > schedule.endDate)) continue
    const group = groups.find(group => group.id === schedule.groupId)
    if (!group) continue
    const blocked = schedule.status === 'NEEDS_ATTENTION'
    const row = { ...schedule, groupName: group.name }
    if (blocked || row.nextDueDate < today) {
      attention.push({ ...row, reason: blocked ? 'blocked' : 'overdue' })
    } else {
      upcoming.push(row)
    }
  }
  upcoming.sort((left, right) => left.nextDueDate.localeCompare(right.nextDueDate))
  attention.sort((left, right) => left.reason.localeCompare(right.reason) || left.nextDueDate.localeCompare(right.nextDueDate))

  return {
    ...spendingSeries(throughDay, periodExpenses), partialMonth: throughDay < monthEnd,
    expenseCount: periodExpenses.length,
    categories: spendingBy(periodExpenses, 'category'),
    merchants: spendingBy(periodExpenses, 'merchant'),
    periodExpenses,
    recentExpenses: periodExpenses.slice(0, summaryLimit),
    comparison, groups, budget, upcoming: upcoming.slice(0, summaryLimit), attention: attention.slice(0, summaryLimit),
  }
}
