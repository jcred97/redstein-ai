import { getSampleBudgets, getSampleExpenses, getSampleSchedules, offsetDay, sampleGroups } from './sampleData'

type ScheduleRow = { id: string; title: string; groupName: string; nextDueDate: string; amountCentavos: number }
type AttentionRow = ScheduleRow & { reason: 'blocked' | 'overdue' }

function lastDayOfMonth(month: string): string {
  const date = new Date(`${month}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + 1, 0)
  return date.toISOString().slice(0, 10)
}

function sumExpenses(expenses: { amountCentavos: number }[]): number {
  return expenses.reduce((sum, expense) => sum + expense.amountCentavos, 0)
}

export function getSummary(today: string, month: string, selectedIds: string[]) {
  const currentMonth = today.slice(0, 7)
  const monthEnd = lastDayOfMonth(month)
  const throughDay = month === currentMonth ? today : monthEnd
  const expenses = getSampleExpenses(today).filter(expense => selectedIds.includes(expense.groupId))
  function expensesThrough(day: string) {
    const firstDay = `${day.slice(0, 7)}-01`
    return expenses.filter(expense => firstDay <= expense.date && expense.date <= day)
  }
  const periodExpenses = expensesThrough(throughDay)
  let comparison = null
  if (month <= currentMonth && month > '0001-01') {
    const previousEnd = offsetDay(`${month}-01`, -1)
    const comparableDay = `${previousEnd.slice(0, 7)}-${today.slice(-2)}`
    const cutoff = month === currentMonth && comparableDay < previousEnd ? comparableDay : previousEnd
    comparison = { throughDay: cutoff, totalCentavos: sumExpenses(expensesThrough(cutoff)) }
  }

  const targets = getSampleBudgets(today).filter(target => target.month === month)
  const groups = sampleGroups.filter(group => selectedIds.includes(group.id)).map(group => ({
    ...group,
    totalCentavos: sumExpenses(periodExpenses.filter(expense => expense.groupId === group.id)),
    budgetCentavos: targets.find(target => target.groupId === group.id)?.targetCentavos ?? null,
  }))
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
  for (const { groupId, blocked, ...schedule } of getSampleSchedules(today)) {
    const group = groups.find(group => group.id === groupId)
    if (!group) continue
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
    throughDay, partialMonth: throughDay < monthEnd,
    totalCentavos: sumExpenses(periodExpenses), expenseCount: periodExpenses.length,
    comparison, groups, budget, upcoming, attention,
  }
}
