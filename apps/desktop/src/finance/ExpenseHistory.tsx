import { useRef, useState } from 'react'
import { amount, date } from './format'
import { lastDayOfMonth } from './summary'
import type { getSampleExpenses } from './sampleData'
import './ExpenseHistory.css'

type HistoryProps = {
  empty: string
  expenses: ReturnType<typeof getSampleExpenses>
  month: string
  day: string
  through: string
  filterKey?: string
}

type Expenses = HistoryProps['expenses']
const pageSize = 25

function periodLabel({ month, day, through }: HistoryProps) {
  if (day) return date(day)
  if (!month) return 'All months'
  return date(month + '-01') + ' – ' + date(through || lastDayOfMonth(month))
}

function countLabel(count: number) {
  return count + (count === 1 ? ' expense' : ' expenses')
}

function total(expenses: Expenses) {
  return amount(expenses.reduce((sum, expense) => sum + expense.amountCentavos, 0))
}

function ExpenseTable({ expenses }: { expenses: Expenses }) {
  return (
    <table className="expense-table" aria-label="Expense history">
      <thead>
        <tr>
          <th>Date</th><th>Title</th><th>Category</th>
          <th>Payment Method</th><th>Payment Provider</th><th>Amount</th>
        </tr>
      </thead>
      <tbody>
        {expenses.map(expense => (
          <tr key={expense.id}>
            <td><time dateTime={expense.date}>{date(expense.date)}</time></td>
            <td>{expense.title}<small>{expense.merchant}</small></td>
            <td>{expense.categoryName}</td>
            <td>{expense.paymentMethod}</td>
            <td>{expense.paymentProvider || <span className="no-provider">—</span>}</td>
            <td>{amount(expense.amountCentavos)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function byDay(expenses: Expenses) {
  const days = new Map<string, Expenses>()
  for (const expense of expenses) {
    const entries = days.get(expense.date)
    if (entries) entries.push(expense)
    else days.set(expense.date, [expense])
  }
  return days
}

function GroupedExpenses({ expenses, visible, period }: { expenses: Expenses; visible: Expenses; period: string }) {
  const days = byDay(expenses)
  return (
    <div className="expense-days">
      <div className="expense-period">
        <div><small>{period}</small><strong>{countLabel(expenses.length)}</strong></div>
        <div><small>Total spent</small><strong>{total(expenses)}</strong></div>
      </div>
      {Array.from(byDay(visible), ([day, entries]) => {
        const fullDay = days.get(day)!
        return (
          <section key={day} aria-labelledby={'expense-day-' + day}>
            <div className="expense-day-heading">
              <div>
                <h3 id={'expense-day-' + day}><time dateTime={day}>{date(day)}</time></h3>
                <small>{countLabel(fullDay.length)}</small>
              </div>
              <strong><span className="expense-sr-only">Daily total </span>{total(fullDay)}</strong>
            </div>
            <ul>
              {entries.map(expense => (
                <li key={expense.id}>
                  <div>
                    <h4>{expense.title}</h4>
                    <small>{expense.merchant}</small>
                    <small>{[expense.categoryName, expense.paymentProvider, expense.paymentMethod].filter(Boolean).join(' / ')}</small>
                  </div>
                  <time dateTime={day}>{date(day)}</time>
                  <strong>{amount(expense.amountCentavos)}</strong>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function HistoryResults({ history, grouped, onPage }: {
  history: HistoryProps
  grouped: boolean
  onPage: () => void
}) {
  const [page, setPage] = useState(1)
  const { expenses, empty } = history
  const pages = Math.ceil(expenses.length / pageSize)
  const visible = expenses.slice((page - 1) * pageSize, page * pageSize)

  function navigate(next: number) {
    setPage(next)
    onPage()
  }

  return (
    <>
      {(!grouped || !expenses.length) && (
        <p>{expenses.length} matching {expenses.length === 1 ? 'expense' : 'expenses'} · <span>{total(expenses)}</span> total</p>
      )}
      {!expenses.length ? <p>{empty}</p> : grouped ?
        <GroupedExpenses expenses={expenses} visible={visible} period={periodLabel(history)} /> :
        <ExpenseTable expenses={visible} />}
      {pages > 1 && (
        <nav aria-label="Expense history pages" className="expense-pages">
          <button disabled={page === 1} onClick={() => navigate(page - 1)}>Previous</button>
          <span aria-live="polite">Page {page} of {pages}</span>
          <button disabled={page === pages} onClick={() => navigate(page + 1)}>Next</button>
        </nav>
      )}
    </>
  )
}

export function ExpenseHistory(history: HistoryProps) {
  const [grouped, setGrouped] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)
  return (
    <section aria-label="Expense history">
      <div className="expense-heading">
        <h2 ref={heading} tabIndex={-1}>Expenses</h2>
        <div role="group" aria-label="Expense history view">
          <button type="button" aria-pressed={!grouped} onClick={() => setGrouped(false)}>Table</button>
          <button type="button" aria-pressed={grouped} onClick={() => setGrouped(true)}>Grouped by day</button>
        </div>
      </div>
      <HistoryResults key={history.filterKey} history={history} grouped={grouped} onPage={() => {
        heading.current?.focus({ preventScroll: true })
        heading.current?.scrollIntoView?.({ block: 'start' })
      }} />
    </section>
  )
}
