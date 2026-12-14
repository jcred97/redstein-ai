import { getSummary, summaryLimit } from './summary'
import type { BudgetOverrides } from './sampleBudgets'
import { useSampleExpenses } from './sampleExpenses'
import { amount, date, monthLabel } from './format'
import { SpendingTrend } from './SpendingTrend'
import './FinanceSummary.css'

function ReportRow({ title, description, centavos }: { title: string; description: string; centavos: number }) {
  return (
    <li>
      <div>{title}<small>{description}</small></div>
      <strong>{amount(centavos)}</strong>
    </li>
  )
}

type Report = ReturnType<typeof getSummary>

type BreakdownProps = {
  by: 'category' | 'merchant'
  rows: Report['categories']
  onSelect?: (row: Report['categories'][number], button: HTMLButtonElement) => void
}

function SpendingBreakdown({ by, rows, onSelect }: BreakdownProps) {
  const heading = 'spending-by-' + by
  return (
    <section className="finance-card" aria-labelledby={heading}>
      <h2 id={heading}>Spending by {by}</h2>
      {rows.length === 0 ? (
        <p className="finance-no-rows">
          {by === 'category' ? 'No expenses in this period.' : 'No named merchants in this period.'}
        </p>
      ) : (
        <ul>
          {rows.slice(0, summaryLimit).map(row => {
            const key = row.groupId + ':' + row.id
            return onSelect ? (
              <li key={key} className="category-item">
                <button type="button" onClick={event => onSelect(row, event.currentTarget)}>
                  <span>{row.name}<small>{row.groupName}</small></span>
                  <strong>{amount(row.totalCentavos)}</strong>
                </button>
              </li>
            ) : (
              <ReportRow key={key} title={row.name} description={row.groupName} centavos={row.totalCentavos} />
            )
          })}
        </ul>
      )}
    </section>
  )
}

function RecentExpenses({ expenses }: { expenses: Report['recentExpenses'] }) {
  return (
    <section className="finance-card" aria-labelledby="recent-heading">
      <h2 id="recent-heading">Recent expenses</h2>
      {expenses.length === 0 ? <p className="finance-no-rows">No expenses in this period.</p> : (
        <ul>
          {expenses.map(expense => (
            <ReportRow key={expense.id} title={expense.title} centavos={expense.amountCentavos}
              description={[expense.groupName, expense.categoryName, expense.merchant, date(expense.date)]
                .filter(Boolean).join(' · ')} />
          ))}
        </ul>
      )}
    </section>
  )
}

type SummaryProps = {
  today: string
  month: string
  selectedIds: string[]
  overrides: BudgetOverrides
  onCategory: (groupId: string, categoryId: string, button: HTMLButtonElement) => void
  onSchedule: (groupId: string, scheduleId: string, button: HTMLButtonElement) => void
}

export function FinanceSummary({ today, month, selectedIds, overrides, onCategory, onSchedule }: SummaryProps) {
  const { expenses, schedules } = useSampleExpenses()
  const report = getSummary(today, month, selectedIds, overrides, expenses, schedules)
  const { comparison, budget, groups, upcoming, attention } = report
  const title = month === today.slice(0, 7) ? 'Spent this month' : 'Spent in ' + monthLabel.format(new Date(month + '-01'))
  const percent = budget.targetCentavos > 0 ? Math.min(100, 100 * budget.spentCentavos / budget.targetCentavos) : 0

  function scheduleRow(item: Report['upcoming'][number], action?: string) {
    return (
      <li key={item.id} className="schedule-item">
        <button type="button" onClick={event => onSchedule(item.groupId, item.id, event.currentTarget)}>
          <span>{item.title}<small>{[item.groupName, action, date(item.nextDueDate)].filter(Boolean).join(' · ')}</small></span>
          <strong>{amount(item.amountCentavos)}</strong>
        </button>
      </li>
    )
  }

  return (
    <>
      <div className="finance-cards">
        <section className="finance-card" aria-labelledby="spent-heading" aria-live="polite">
          <h2 id="spent-heading">{title}</h2>
          <p className="spent-amount">{amount(report.totalCentavos)}</p>
          <p className="expense-count">
            {report.expenseCount} {report.expenseCount === 1 ? 'expense' : 'expenses'}
            {report.partialMonth && <> · Through {date(report.throughDay)}</>}
          </p>
          {comparison && (
            <dl>
              <dt>Previous period through {date(comparison.throughDay)}</dt>
              <dd>{amount(comparison.totalCentavos)}</dd>
            </dl>
          )}
        </section>

        <section className="finance-card" aria-labelledby="budget-heading">
          <h2 id="budget-heading">Budget progress</h2>
          <p className="budget-count">{budget.groupCount} of {groups.length} groups budgeted</p>
          {budget.groupCount > 0 ? (
            <>
              <p className="budget-amount">{amount(budget.spentCentavos)} of {amount(budget.targetCentavos)}</p>
              <div className="budget-track" aria-hidden="true"><div style={{ width: percent + '%' }} /></div>
            </>
          ) : <p>Set a monthly target in an expense group’s dashboard.</p>}
          {budget.groupCount < groups.length && (
            <p className="unbudgeted"><span>{amount(budget.unbudgetedCentavos)}</span> unbudgeted spending</p>
          )}
          <details>
            <summary>Budgets by group</summary>
            <ul>
              {groups.map(group => (
                <ReportRow key={group.id} title={group.name} centavos={group.totalCentavos}
                  description={group.budgetCentavos === null ? 'No target' : 'Target ' + amount(group.budgetCentavos)} />
              ))}
            </ul>
          </details>
        </section>

        <section className="finance-card" aria-labelledby="upcoming-heading">
          <h2 id="upcoming-heading">Upcoming expenses</h2>
          <p>Scheduled from {date(today)}.</p>
          {upcoming.length === 0 ? <p className="no-schedule">No upcoming recurring expenses.</p> : (
            <ul>{upcoming.map(item => scheduleRow(item))}</ul>
          )}
        </section>
      </div>

      {attention.length > 0 && (
        <section className="finance-card" aria-labelledby="attention-heading">
          <h2 id="attention-heading">Needs attention</h2>
          <ul>
            {attention.map(item => {
              const action = item.reason === 'blocked' ? 'Check bank and payment settings, then resume' : 'Run due expenses'
              return scheduleRow(item, action)
            })}
          </ul>
        </section>
      )}

      <div className="finance-breakdowns">
        <div>
          <SpendingTrend dashboard={report} />
          <RecentExpenses expenses={report.recentExpenses} />
        </div>
        <div>
          <SpendingBreakdown by="category" rows={report.categories}
            onSelect={(row, button) => onCategory(row.groupId, row.id, button)} />
          <SpendingBreakdown by="merchant" rows={report.merchants} />
        </div>
      </div>
    </>
  )
}
