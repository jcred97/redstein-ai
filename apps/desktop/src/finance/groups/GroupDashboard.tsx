import { amount, monthLabel } from '../format'
import { SpendingTrend } from '../reporting/SpendingTrend'
import { IncomingBills } from '../billing/IncomingBills'
import { MonthlyBudgetCard } from '../budgets/MonthlyBudgetCard'
import type { useSampleBudgets } from '../sample/sampleBudgets'
import { useSampleExpenses } from '../sample/sampleExpenses'
import { getSummary } from '../reporting/summary'
import '../reporting/FinanceCards.css'
import './GroupDashboard.css'

type GroupDashboardProps = {
  groupId: string
  month: string
  today: string
  onMonthChange: (month: string) => void
  budgets: ReturnType<typeof useSampleBudgets>
  onExpenses: (categoryId?: string) => void
  onBilling: () => void
}

function adjacentMonth(month: string, offset: number) {
  const date = new Date(`${month}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + offset)
  if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return null
  return date.toISOString().slice(0, 7)
}

export function GroupDashboard({ groupId, month, today, budgets, onMonthChange, onExpenses, onBilling }: GroupDashboardProps) {
  const { expenses, schedules, groups } = useSampleExpenses()
  const report = getSummary(today, month, [groupId], budgets.overrides, expenses, schedules, groups)
  const label = monthLabel.format(new Date(`${month}-01T00:00:00Z`))
  const previous = adjacentMonth(month, -1)
  const next = adjacentMonth(month, 1)

  return (
    <div className="group-dashboard">
      <nav aria-label="Dashboard month" className="group-month-nav">
        <div>
          <button aria-label="Previous month" disabled={!previous} onClick={() => previous && onMonthChange(previous)}>‹</button>
          <time dateTime={month}>{label}</time>
          <button aria-label="Next month" disabled={!next} onClick={() => next && onMonthChange(next)}>›</button>
        </div>
        {month !== today.slice(0, 7) && <button onClick={() => onMonthChange(today.slice(0, 7))}>This month</button>}
      </nav>
      <MonthlyBudgetCard key={groupId + ':' + month} month={month}
        totalCentavos={report.totalCentavos} expenseCount={report.expenseCount}
        budgetCentavos={report.groups[0].budgetCentavos}
        onSave={value => budgets.save(groupId, month, value)} />
      <div className="finance-breakdowns">
        <section className="finance-card group-category-card" aria-label="Spending by category">
          <h2>Spending by category</h2>
          {report.categories.length ? <ul>{report.categories.map(row => (
            <li key={row.id} className="category-item">
              <button type="button" onClick={() => onExpenses(row.id)}>
                <span>{row.name}</span>
                <strong>{amount(row.totalCentavos)} <span aria-hidden="true">›</span></strong>
                <span className="budget-track" aria-hidden="true">
                  <span style={{ width: `${row.totalCentavos / report.totalCentavos * 100}%` }} />
                </span>
              </button>
            </li>
          ))}</ul> : <p>No expenses in this period.</p>}
          <button className="group-view-expenses" onClick={() => onExpenses()}>View expenses</button>
        </section>
        <SpendingTrend dashboard={report} />
      </div>
      <IncomingBills groupId={groupId} onBilling={onBilling} />
    </div>
  )
}
