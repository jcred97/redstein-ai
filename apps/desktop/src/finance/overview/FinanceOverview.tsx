import { useState } from 'react'
import type { GroupView } from '../groups/groupView'
import { useSampleExpenses } from '../sample/sampleExpenses'
import { FinanceSummary } from './FinanceSummary'
import './FinanceOverview.css'

type FinanceOverviewProps = {
  today: string
  hidden: boolean
  onOpen: (button: HTMLButtonElement, destination: GroupView) => void
}

function validMonth(value: string) {
  return /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

export function FinanceOverview({ today, hidden, onOpen }: FinanceOverviewProps) {
  const { groups, budgets } = useSampleExpenses()
  const [month, setMonth] = useState(today.slice(0, 7))
  const [selectedIds, setSelectedIds] = useState<string[]>(() => groups.slice(0, 1).map(group => group.id))
  const included = groups.filter(group => selectedIds.includes(group.id))

  function openFromOverview(button: HTMLButtonElement, destination: Omit<GroupView, 'month' | 'fromReport'>) {
    onOpen(button, { ...destination, month, fromReport: true })
  }

  function toggleGroup(id: string, checked: boolean) {
    setSelectedIds(ids => checked ? [...ids, id] : ids.filter(value => value !== id))
  }

  return (
    <div className="finance-frame" hidden={hidden}>
      <header>
        <h1>Overview</h1>
        <span>Sample data</span>
      </header>
      <form className="finance-filters" aria-label="Overview filters" onSubmit={event => event.preventDefault()}>
        <div>
          <label htmlFor="finance-month">Month</label>
          <input id="finance-month" type="month" name="month" min="0001-01" max="9999-12"
            defaultValue={month} aria-describedby="finance-timezone"
            onClick={event => {
              try { event.currentTarget.showPicker?.() } catch { return }
            }}
            onChange={({ currentTarget }) => {
              if (validMonth(currentTarget.value)) setMonth(currentTarget.value)
            }}
            onBlur={({ currentTarget }) => {
              if (!validMonth(currentTarget.value)) currentTarget.value = month
            }}
          />
          <small id="finance-timezone">Manila time</small>
        </div>
        <div>
          <span id="finance-groups">Expense groups</span>
          <details>
            <summary aria-labelledby="finance-groups finance-count">
              <span id="finance-count">{included.length} included</span>
            </summary>
            <fieldset aria-label="Expense groups included in the report">
              {groups.map(group => (
                <label key={group.id}>
                  <input type="checkbox" name="group" value={group.id} checked={selectedIds.includes(group.id)}
                    onChange={event => toggleGroup(group.id, event.currentTarget.checked)} />
                  {group.name}
                </label>
              ))}
            </fieldset>
          </details>
        </div>
      </form>
      {included.length === 0 ? (
        <section className="finance-empty">
          <h2>{groups.length ? 'No expense groups selected' : 'No expense groups yet'}</h2>
          <p>{groups.length ? 'Select at least one group to see spending totals and activity.' :
            'Open Expense Groups to create your first group.'}</p>
        </section>
      ) : (
        <>
          <section className="finance-included" aria-label="Included expense groups">
            Included groups
            <ul>{included.map(group => (
              <li key={group.id}>
                <button onClick={event => openFromOverview(event.currentTarget, { groupId: group.id, tab: 'Expenses' })}>
                  {group.name}
                </button>
              </li>
            ))}</ul>
          </section>
          <FinanceSummary today={today} month={month} selectedIds={selectedIds} overrides={budgets.overrides}
            onSchedule={(groupId, scheduleId, button) => openFromOverview(button, { groupId, tab: 'Recurring', scheduleId })}
            onCategory={(groupId, categoryId, button) => openFromOverview(button, { groupId, tab: 'Expenses', categoryId })}
            onPurchase={(groupId, expenseId, button) => openFromOverview(button, { groupId, tab: 'Expenses', expenseId })}
            onMerchant={(groupId, merchant, button) => openFromOverview(button, { groupId, tab: 'Expenses', merchant })}
            onBudget={(groupId, button) => openFromOverview(button, { groupId, tab: 'Dashboard' })} />
        </>
      )}
    </div>
  )
}
