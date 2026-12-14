import { useLayoutEffect, useRef, useState } from 'react'
import { GroupExpenses, type ExpenseFilters } from './GroupExpenses'
import { GroupDashboard } from './GroupDashboard'
import { GroupCategories, NewCategoryButton } from './GroupCategories'
import { PaymentProviders } from './PaymentProviders'
import { BillingTab } from './BillingTab'
import type { useSampleBudgets } from './sampleBudgets'
import { GroupSwitcher } from './GroupSwitcher'
import { GroupSettings } from './ExpenseGroups'
import { NewRecurringButton, RecurringExpenses } from './RecurringExpenses'
import { ExpenseEditor } from './ExpenseEditor'
import { useSampleExpenses } from './sampleExpenses'
import type { SampleExpense } from './sampleData'

const tabs = ['Dashboard', 'Expenses', 'Recurring', 'Billing', 'Categories', 'Payment Provider'] as const
type Tab = typeof tabs[number]
export type GroupView = {
  groupId: string
  tab: Tab
  month: string
  categoryId?: string
  merchant?: string
  filters?: ExpenseFilters
  expenseId?: string
  payLater?: boolean
  scheduleId?: string
  fromReport?: boolean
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
  const [grouped, setGrouped] = useState(false)
  const { groupId, tab, month } = view
  const { groups, categoriesFor, providersFor, saveExpense, deleteExpense } = useSampleExpenses()
  const group = groups.find(row => row.id === groupId)
  const categories = categoriesFor(groupId)
  const [editor, setEditor] = useState<{ mode: 'create' | 'edit' | 'delete'; expense?: SampleExpense } | null>(null)
  const frame = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const workspace = frame.current?.closest('.workspace')
    if (workspace) workspace.scrollTop = 0
  }, [groupId, tab])

  function selectTab(next: Tab) {
    setView({ ...view, tab: next, scheduleId: undefined, payLater: undefined })
  }

  function switchGroup(id: string) {
    if (!id) return onGroups()
    setGrouped(false)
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
        {group && <GroupSettings key={groupId} group={group} onDuplicate={switchGroup} onDelete={onGroups} />}
        {(tab === 'Categories' || (tab === 'Recurring' && !categories.size)) &&
          <NewCategoryButton key={groupId} groupId={groupId} />}
        {tab === 'Recurring' && categories.size > 0 &&
          <NewRecurringButton key={groupId} groupId={groupId} today={today} />}
        {(tab === 'Dashboard' || tab === 'Expenses') && (
          <div className="new-expense">
            <button disabled={!categories.size} onClick={() => setEditor({ mode: 'create' })}>+ New Expense</button>
            {!categories.size && <small>Create a category first.</small>}
          </div>
        )}
      </header>
      {editor && (
        <ExpenseEditor {...editor} groupId={groupId} today={today} categories={categories} fromBilling={tab === 'Billing'}
          providersFor={method => providersFor(groupId, method)}
          onSave={saveExpense} onDelete={deleteExpense} onClose={() => setEditor(null)} />
      )}
      <nav className="group-tabs" aria-label="Expense group views">
        {tabs.map(name => <button key={name} aria-current={name === tab ? 'page' : undefined}
          onClick={() => selectTab(name)}>{name}</button>)}
      </nav>
      {tab === 'Dashboard' ? (
        <GroupDashboard groupId={groupId} today={today} month={month} budgets={budgets}
          onMonthChange={value => setView({ groupId, tab, month: value })}
          onExpenses={categoryId => setView({ groupId, month, tab: 'Expenses', categoryId, fromReport: true })}
          onBilling={() => selectTab('Billing')} />
      ) : tab === 'Expenses' ? (
        <GroupExpenses key={groupId} view={view} today={today} categories={categories}
          grouped={grouped} onGroupedChange={setGrouped}
          setFilters={filters => setView({ groupId, tab, month: filters.month || month, filters })}
          onAction={(mode, expense) => setEditor({ mode, expense })} />
      ) : tab === 'Billing' ? (
        <BillingTab key={groupId} groupId={groupId} today={today}
          onExpense={expense => setView({ groupId, month: expense.date.slice(0, 7), tab: 'Expenses', expenseId: expense.id })}
          onPayLater={() => setView({ groupId, month, tab: 'Payment Provider', payLater: true })}
          onPurchase={expense => setEditor({ mode: expense ? 'edit' : 'create', expense })} />
      ) : tab === 'Categories' ? (
        <GroupCategories key={groupId} groupId={groupId} />
      ) : tab === 'Payment Provider' ? (
        <PaymentProviders groupId={groupId} startOnPayLater={view.payLater} />
      ) : (
        <RecurringExpenses key={groupId} groupId={groupId} today={today} scheduleId={view.scheduleId}
          onCategories={() => selectTab('Categories')} />
      )}
    </div>
  )
}
