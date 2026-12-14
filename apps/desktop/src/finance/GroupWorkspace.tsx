import { useLayoutEffect, useRef, useState } from 'react'
import { GroupExpenses } from './GroupExpenses'
import { GroupDashboard } from './GroupDashboard'
import { GroupCategories, NewCategoryButton } from './GroupCategories'
import { PaymentProviders } from './PaymentProviders'
import { IncomingBills } from './IncomingBills'
import type { useSampleBudgets } from './sampleBudgets'
import { GroupSwitcher } from './GroupSwitcher'
import { amount, date } from './format'
import { ExpenseEditor } from './ExpenseEditor'
import { useSampleExpenses } from './sampleExpenses'
import { getSampleSchedules, type SampleExpense } from './sampleData'

const tabs = ['Dashboard', 'Expenses', 'Recurring', 'Billing', 'Categories', 'Payment Provider'] as const
type Tab = typeof tabs[number]
export type GroupView = { groupId: string; tab: Tab; month: string; categoryId?: string; fromReport?: boolean }

function RecurringExpenses({ groupId, today }: { groupId: string; today: string }) {
  const schedules = getSampleSchedules(today).filter(row => row.groupId === groupId)
    .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))
  return (
    <section className="finance-card" aria-label="Recurring">
      <h2>Recurring</h2>
      {schedules.length ? (
        <ul>{schedules.map(row => (
          <li key={row.id}>
            <div>{row.title}<small>{row.blocked ? 'Needs attention' : row.nextDueDate < today ? 'Overdue' : 'Next due'} · {date(row.nextDueDate)}</small></div>
            <strong>{amount(row.amountCentavos)}</strong>
          </li>
        ))}</ul>
      ) : <p>No recurring expenses yet</p>}
    </section>
  )
}

type Props = {
  initial: GroupView
  today: string
  budgets: ReturnType<typeof useSampleBudgets>
  onGroups: () => void
  onBack?: () => void
}

export function GroupWorkspace({ initial, today, budgets, onGroups, onBack }: Props) {
  const [view, setView] = useState(initial)
  const { groupId, tab, month } = view
  const { categoriesFor, providersFor, saveExpense, deleteExpense } = useSampleExpenses()
  const categories = categoriesFor(groupId)
  const [editor, setEditor] = useState<{ mode: 'create' | 'edit' | 'delete'; expense?: SampleExpense } | null>(null)
  const frame = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const workspace = frame.current?.closest('.workspace')
    if (workspace) workspace.scrollTop = 0
  }, [groupId, tab])

  function selectTab(next: Tab) {
    setView({ groupId, tab: next, month })
  }

  function switchGroup(id: string) {
    if (!id) return onGroups()
    setView({ groupId: id, tab, month: tab === 'Dashboard' ? month : today.slice(0, 7) })
  }

  return (
    <div className="finance-frame group-workspace" ref={frame}>
      {onBack && <button className="expense-back" autoFocus onClick={onBack}>
        <span aria-hidden="true">← </span>Back to Overview
      </button>}
      <header>
        <GroupSwitcher groupId={groupId} onChange={switchGroup} />
        <span>Sample data</span>
        {tab === 'Categories' && <NewCategoryButton key={groupId} groupId={groupId} />}
        {(tab === 'Dashboard' || tab === 'Expenses') && (
          <div className="new-expense">
            <button disabled={!categories.size} onClick={() => setEditor({ mode: 'create' })}>+ New Expense</button>
            {!categories.size && <small>Create a category first.</small>}
          </div>
        )}
      </header>
      {editor && (
        <ExpenseEditor {...editor} groupId={groupId} today={today} categories={categories}
          providersFor={method => providersFor(groupId, method)}
          onSave={saveExpense} onDelete={deleteExpense} onClose={() => setEditor(null)} />
      )}
      <nav className="group-tabs" aria-label="Expense group views">
        {tabs.map(name => <button key={name} aria-current={name === tab ? 'page' : undefined}
          onClick={() => selectTab(name)}>{name}</button>)}
      </nav>
      {tab === 'Dashboard' ? (
        <GroupDashboard groupId={groupId} today={today} month={month} budgets={budgets}
          onMonthChange={value => setView({ ...view, month: value })}
          onExpenses={categoryId => setView({ groupId, month, tab: 'Expenses', categoryId, fromReport: true })}
          onBilling={() => selectTab('Billing')} />
      ) : tab === 'Expenses' ? (
        <GroupExpenses key={groupId} view={view} today={today} categories={categories}
          onAction={(mode, expense) => setEditor({ mode, expense })} />
      ) : tab === 'Billing' ? (
        <IncomingBills groupId={groupId} today={today} />
      ) : tab === 'Categories' ? (
        <GroupCategories key={groupId} groupId={groupId} />
      ) : tab === 'Payment Provider' ? (
        <PaymentProviders groupId={groupId} />
      ) : (
        <RecurringExpenses groupId={groupId} today={today} />
      )}
    </div>
  )
}
