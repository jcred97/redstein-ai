import { useState } from 'react'
import { amount, date, monthLabel } from './format'
import type { getSummary } from './summary'
import './ExpenseHistory.css'

export type CategoryHistory = {
  group: string
  category: string
  month: string
  through?: string
  expenses: ReturnType<typeof getSummary>['periodExpenses']
}

type Expenses = CategoryHistory['expenses']

function total(expenses: Expenses) {
  return amount(expenses.reduce((sum, expense) => sum + expense.amountCentavos, 0))
}

function ExpenseTable({ expenses }: { expenses: Expenses }) {
  return (
    <table className="expense-table" aria-label="Expense history">
      <thead>
        <tr><th>Date</th><th>Title</th><th>Category</th><th>Amount</th></tr>
      </thead>
      <tbody>
        {expenses.map(expense => (
          <tr key={expense.id}>
            <td><time dateTime={expense.date}>{date(expense.date)}</time></td>
            <td>{expense.title}<small>{expense.merchant}</small></td>
            <td>{expense.categoryName}</td>
            <td>{amount(expense.amountCentavos)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function GroupedExpenses({ expenses }: { expenses: Expenses }) {
  const days = new Map<string, Expenses>()
  for (const expense of expenses) {
    const entries = days.get(expense.date)
    if (entries) entries.push(expense)
    else days.set(expense.date, [expense])
  }
  return (
    <div className="expense-days">
      {Array.from(days, ([day, entries]) => (
        <section key={day}>
          <h3><time dateTime={day}>{date(day)}</time><strong>{total(entries)}</strong></h3>
          <ul>
            {entries.map(expense => (
              <li key={expense.id}>
                <div>{expense.title}<small>{expense.merchant} · {expense.categoryName}</small></div>
                <strong>{amount(expense.amountCentavos)}</strong>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export function ExpenseHistory({ history, onBack }: { history: CategoryHistory; onBack: () => void }) {
  const [grouped, setGrouped] = useState(false)
  const { group, category, month, through, expenses } = history
  return (
    <div className="finance-frame expense-history">
      <button type="button" className="expense-back" autoFocus onClick={onBack}>
        <span aria-hidden="true">← </span>Back to Overview
      </button>
      <header><h1>{group}</h1><span>Sample data</span></header>
      <dl className="expense-scope">
        <div><dt>Month</dt><dd>{monthLabel.format(new Date(month + '-01'))}</dd></div>
        <div><dt>Category</dt><dd>{category}</dd></div>
        {through && <div><dt>Through</dt><dd>{date(through)}</dd></div>}
      </dl>
      <section aria-label="Expense history">
        <div className="expense-heading">
          <h2>Expenses</h2>
          <div role="group" aria-label="Expense history view">
            <button type="button" aria-pressed={!grouped} onClick={() => setGrouped(false)}>Table</button>
            <button type="button" aria-pressed={grouped} onClick={() => setGrouped(true)}>Grouped by day</button>
          </div>
        </div>
        <p>{expenses.length} matching {expenses.length === 1 ? 'expense' : 'expenses'} · <span>{total(expenses)}</span> total</p>
        {grouped ? <GroupedExpenses expenses={expenses} /> : <ExpenseTable expenses={expenses} />}
      </section>
    </div>
  )
}
