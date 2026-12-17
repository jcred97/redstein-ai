import { useId, useRef, useState, type ReactNode } from 'react'
import { amount, date } from '../format'
import { lastDayOfMonth } from '../reporting/summary'
import type { SampleExpense } from '../sample/sampleData'
import './ExpenseHistory.css'

export type ExpenseAction = (mode: 'edit' | 'delete', expense: SampleExpense) => void

type HistoryProps = {
  fileActions?: ReactNode
  grouped: boolean
  onGroupedChange: (value: boolean) => void
  empty: string
  expenses: SampleExpense[]
  onAction?: ExpenseAction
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

function ExpenseActions({ expense, onAction }: { expense: SampleExpense; onAction: ExpenseAction }) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  function choose(mode: 'edit' | 'delete') {
    menu.current?.hidePopover()
    trigger.current?.focus({ preventScroll: true })
    onAction(mode, expense)
  }
  return (
    <div className="expense-actions">
      <button ref={trigger} type="button" popoverTarget={id} aria-label={`Actions for ${expense.title}`}>⋯</button>
      <div ref={menu} id={id} popover="auto" className="expense-menu"
        onKeyDown={event => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            const buttons = event.currentTarget.querySelectorAll('button')
            buttons[event.target === buttons[0] ? 1 : 0].focus()
          }
        }}>
        <button aria-label={`Edit expense: ${expense.title}`} onClick={() => choose('edit')}>Edit</button>
        <button aria-label={`Delete expense: ${expense.title}`} onClick={() => choose('delete')}>Delete</button>
      </div>
    </div>
  )
}

function ExpenseDate({ expense }: { expense: SampleExpense }) {
  const { date: day, time } = expense
  const hour = Number(time?.slice(0, 2))
  return (
    <time dateTime={time ? day + 'T' + time : day}>
      {date(day)}
      {time && <small>{hour % 12 || 12}:{time.slice(3, 5)} {hour < 12 ? 'AM' : 'PM'}</small>}
    </time>
  )
}

type Rows = Pick<HistoryProps, 'expenses' | 'onAction'>

function ExpenseTable({ expenses, onAction }: Rows) {
  return (
    <table className="expense-table" aria-label="Expense history">
      <thead>
        <tr>
          <th>Date</th><th>Title</th><th>Category</th>
          <th>Payment Method</th><th>Payment Provider</th><th>Amount</th>
          {onAction && <th><span className="expense-sr-only">Actions</span></th>}
        </tr>
      </thead>
      <tbody>
        {expenses.map(expense => (
          <tr key={expense.id}>
            <td><ExpenseDate expense={expense} /></td>
            <td>{expense.title}{expense.merchant && <small>{expense.merchant}</small>}</td>
            <td>{expense.categoryName}</td>
            <td>{expense.paymentMethod || '—'}</td>
            <td>{expense.paymentProvider || <span className="no-provider">—</span>}</td>
            <td>{amount(expense.amountCentavos)}</td>
            {onAction && <td><ExpenseActions expense={expense} onAction={onAction} /></td>}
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

function GroupedExpenses({ expenses, visible, period, onAction }: Rows & { visible: Expenses; period: string }) {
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
                    {expense.merchant && <small>{expense.merchant}</small>}
                    <small>{[expense.categoryName, expense.paymentProvider, expense.paymentMethod].filter(Boolean).join(' / ')}</small>
                  </div>
                  <ExpenseDate expense={expense} />
                  <strong>{amount(expense.amountCentavos)}</strong>
                  {onAction && <ExpenseActions expense={expense} onAction={onAction} />}
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

function HistoryResults({ history, onPage }: {
  history: HistoryProps
  onPage: () => void
}) {
  const [requestedPage, setPage] = useState(1)
  const { expenses, empty, onAction, grouped } = history
  const pages = Math.ceil(expenses.length / pageSize)
  const page = Math.min(requestedPage, pages || 1)
  if (page !== requestedPage) setPage(page)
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
        <GroupedExpenses expenses={expenses} visible={visible} period={periodLabel(history)} onAction={onAction} /> :
        <ExpenseTable expenses={visible} onAction={onAction} />}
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
  const { grouped, onGroupedChange } = history
  const heading = useRef<HTMLHeadingElement>(null)
  return (
    <section aria-label="Expense history">
      <div className="expense-heading">
        <h2 ref={heading} tabIndex={-1}>Expenses</h2>
        {history.fileActions}
        <div role="group" aria-label="Expense history view">
          <button type="button" aria-pressed={!grouped} onClick={() => onGroupedChange(false)}>Table</button>
          <button type="button" aria-pressed={grouped} onClick={() => onGroupedChange(true)}>Grouped by day</button>
        </div>
      </div>
      <HistoryResults key={history.filterKey} history={history} onPage={() => {
        heading.current?.focus({ preventScroll: true })
        heading.current?.scrollIntoView?.({ block: 'start' })
      }} />
    </section>
  )
}
