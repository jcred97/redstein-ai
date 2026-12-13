import { useLayoutEffect, useRef, useState } from 'react'
import { ExpenseHistory } from './ExpenseHistory'
import { GroupDashboard } from './GroupDashboard'
import { IncomingBills } from './IncomingBills'
import type { useSampleBudgets } from './sampleBudgets'
import { GroupSwitcher } from './GroupSwitcher'
import { amount, date } from './format'
import { getSampleExpenses, getSampleSchedules } from './sampleData'
import { getSummary } from './summary'

const tabs = ['Dashboard', 'Expenses', 'Recurring', 'Billing', 'Categories', 'Payment Provider'] as const
type Tab = typeof tabs[number]
export type GroupView = { groupId: string; tab: Tab; month: string; categoryId?: string }

function GroupExpenses({ view, today }: { view: GroupView; today: string }) {
  const report = getSummary(today, view.month, [view.groupId])
  const expenses = report.periodExpenses.filter(row => !view.categoryId || row.categoryId === view.categoryId)
  return (
    <ExpenseHistory month={view.month} through={report.partialMonth ? report.throughDay : undefined}
      category={view.categoryId ? expenses[0]?.categoryName : undefined} expenses={expenses} />
  )
}

function GroupRecords({ groupId, tab, today }: { groupId: string; tab: Tab; today: string }) {
  const [payLater, setPayLater] = useState(false)
  const records = getSampleExpenses(today).filter(row => row.groupId === groupId)
  const categories = [...new Set(records.map(row => row.categoryName))].sort()
  const schedules = getSampleSchedules(today).filter(row => row.groupId === groupId)
    .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))
  return (
    <section className="finance-card" aria-label={tab}>
      <h2>{tab}</h2>
      {tab === 'Categories' && (categories.length ? (
        <ul>{categories.map(name => {
          const count = records.filter(row => row.categoryName === name).length
          return <li key={name}>{name}<small>{count} {count === 1 ? 'expense' : 'expenses'}</small></li>
        })}</ul>
      ) : <p>No categories yet</p>)}
      {tab === 'Recurring' && (schedules.length ? (
        <ul>{schedules.map(row => (
          <li key={row.id}>
            <div>{row.title}<small>{row.blocked ? 'Needs attention' : row.nextDueDate < today ? 'Overdue' : 'Next due'} · {date(row.nextDueDate)}</small></div>
            <strong>{amount(row.amountCentavos)}</strong>
          </li>
        ))}</ul>
      ) : <p>No recurring expenses yet</p>)}
      {tab === 'Payment Provider' && (
        <>
          <nav className="group-tabs" aria-label="Payment Provider views">
            <button aria-current={!payLater ? 'page' : undefined} onClick={() => setPayLater(false)}>Banks</button>
            <button aria-current={payLater ? 'page' : undefined} onClick={() => setPayLater(true)}>Pay Later</button>
          </nav>
          <p>{payLater ? 'No Pay Later providers enabled.' : 'No banks yet.'}</p>
        </>
      )}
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
      <header><GroupSwitcher groupId={groupId} onChange={switchGroup} /><span>Sample data</span></header>
      <nav className="group-tabs" aria-label="Expense group views">
        {tabs.map(name => <button key={name} aria-current={name === tab ? 'page' : undefined}
          onClick={() => selectTab(name)}>{name}</button>)}
      </nav>
      {tab === 'Dashboard' ? (
        <GroupDashboard groupId={groupId} today={today} month={month} budgets={budgets}
          onMonthChange={value => setView({ ...view, month: value })}
          onExpenses={categoryId => setView({ groupId, month, tab: 'Expenses', categoryId })}
          onBilling={() => selectTab('Billing')} />
      ) : tab === 'Expenses' ? (
        <GroupExpenses view={view} today={today} />
      ) : tab === 'Billing' ? (
        <IncomingBills groupId={groupId} today={today} />
      ) : (
        <GroupRecords key={tab} groupId={groupId} tab={tab} today={today} />
      )}
    </div>
  )
}
