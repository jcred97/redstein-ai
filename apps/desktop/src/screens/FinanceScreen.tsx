import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import '@fontsource-variable/geist'
import { getManilaToday } from '../finance/sampleData'
import { SampleExpensesProvider, useSampleExpenses } from '../finance/sampleExpenses'
import { FinanceSummary } from '../finance/FinanceSummary'
import { ExpenseGroups } from '../finance/ExpenseGroups'
import { GroupWorkspace, type GroupView } from '../finance/GroupWorkspace'
import './FinanceScreen.css'

function validMonth(value: string) {
  return /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

export function FinanceScreen() {
  const [today, setToday] = useState(getManilaToday)

  useEffect(() => {
    let timer: number
    function refreshDate() {
      window.clearTimeout(timer)
      const day = getManilaToday()
      setToday(day)
      const nextMidnight = Date.parse(day + 'T00:00:00+08:00') + 24 * 60 * 60 * 1000
      timer = window.setTimeout(refreshDate, nextMidnight - Date.now())
    }

    refreshDate()
    window.addEventListener('focus', refreshDate)
    document.addEventListener('visibilitychange', refreshDate)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('focus', refreshDate)
      document.removeEventListener('visibilitychange', refreshDate)
    }
  }, [])

  return (
    <SampleExpensesProvider today={today}>
      <FinanceWorkspace today={today} />
    </SampleExpensesProvider>
  )
}

function FinanceWorkspace({ today }: { today: string }) {
  const { groups, budgets } = useSampleExpenses()
  const currentMonth = today.slice(0, 7)
  const [month, setMonth] = useState(currentMonth)
  const [selectedIds, setSelectedIds] = useState<string[]>(() => groups.slice(0, 1).map(group => group.id))
  const included = groups.filter(group => selectedIds.includes(group.id))
  const [view, setView] = useState<'overview' | 'groups' | GroupView>('overview')
  const screen = useRef<HTMLElement>(null)
  const origin = useRef<{ button: HTMLButtonElement; scrollTop: number } | null>(null)

  function openFromOverview(button: HTMLButtonElement, destination: Omit<GroupView, 'month' | 'fromReport'>) {
    origin.current = { button, scrollTop: button.closest('.workspace')?.scrollTop ?? 0 }
    setView({ ...destination, month, fromReport: true })
  }

  useLayoutEffect(() => {
    const workspace = screen.current?.closest('.workspace')
    if (workspace) workspace.scrollTop = view === 'overview' ? origin.current?.scrollTop ?? 0 : 0
    if (view === 'overview' && origin.current) {
      const target = origin.current.button.isConnected ? origin.current.button : screen.current?.querySelector('button')
      target?.focus({ preventScroll: true })
      origin.current = null
    }
  }, [view])

  function showGroups() {
    origin.current = null
    setView('groups')
  }

  function toggleGroup(id: string, checked: boolean) {
    setSelectedIds(ids => checked ? [...ids, id] : ids.filter(value => value !== id))
  }

  return (
    <main className="finance-screen" aria-label="Finance" ref={screen}>
      <nav className="finance-nav" aria-label="Finance navigation">
        <button aria-current={view === 'overview' ? 'page' : undefined}
          onClick={() => setView('overview')}>Overview</button>
        <button aria-current={view === 'groups' ? 'page' : view === 'overview' ? undefined : 'location'}
          onClick={showGroups}>Expense Groups</button>
      </nav>
      {view === 'groups' && <ExpenseGroups onOpen={groupId =>
        setView({ groupId, tab: 'Dashboard', month: currentMonth })} />}
      {typeof view === 'object' && (
        <GroupWorkspace initial={view} today={today} budgets={budgets} onGroups={showGroups}
          onBack={view.fromReport ? () => setView('overview') : undefined} />
      )}
      <div className="finance-frame" hidden={view !== 'overview'}>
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
    </main>
  )
}
