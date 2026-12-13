import { amount, monthLabel } from './format'
import { SpendingTrend } from './SpendingTrend'
import { getSummary } from './summary'
import './FinanceSummary.css'
import './GroupDashboard.css'

type GroupDashboardProps = {
  groupId: string
  month: string
  today: string
  onMonthChange: (month: string) => void
  onExpenses: () => void
}

function adjacentMonth(month: string, offset: number) {
  const date = new Date(`${month}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + offset)
  if (date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999) return null
  return date.toISOString().slice(0, 7)
}

export function GroupDashboard({ groupId, month, today, onMonthChange, onExpenses }: GroupDashboardProps) {
  const report = getSummary(today, month, [groupId])
  const target = report.groups[0]?.budgetCentavos ?? null
  const remaining = target === null ? null : target - report.totalCentavos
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
      <section className="finance-card group-budget" aria-label={target === null ? 'Spending summary' : 'Monthly budget'}>
        {target !== null && <h2>Monthly budget</h2>}
        <dl>
          <div>
            <dt>Total spent</dt>
            <dd className="spent-amount">{amount(report.totalCentavos)}</dd>
            <dd className="group-expense-count">{report.expenseCount} {report.expenseCount === 1 ? 'expense' : 'expenses'}</dd>
          </div>
          {target !== null && remaining !== null && <>
            <div><dt>Budget target</dt><dd>{amount(target)}</dd></div>
            <div>
              <dt>{remaining < 0 ? 'Over budget' : 'Remaining'}</dt>
              <dd className={remaining < 0 ? 'group-over' : 'group-remaining'}>{amount(Math.abs(remaining))}</dd>
            </div>
          </>}
        </dl>
        {target === null
          ? <p>No budget set for {label}.</p>
          : <div className="budget-track" aria-hidden="true"><div style={{ width: `${Math.min(report.totalCentavos / target, 1) * 100}%` }} /></div>}
      </section>
      <div className="finance-breakdowns">
        <SpendingTrend dashboard={report} />
        <section className="finance-card group-category-card" aria-label="Spending by category">
          <h2>Spending by category</h2>
          {report.categories.length ? <ul>{report.categories.map(row => (
            <li key={row.id}>
              <span>{row.name}</span><strong>{amount(row.totalCentavos)}</strong>
              <div className="budget-track" aria-hidden="true"><div style={{ width: `${row.totalCentavos / report.totalCentavos * 100}%` }} /></div>
            </li>
          ))}</ul> : <p>No expenses in this period.</p>}
          <button className="group-view-expenses" onClick={onExpenses}>View expenses</button>
        </section>
      </div>
    </div>
  )
}
