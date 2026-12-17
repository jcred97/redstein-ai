import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import '@fontsource-variable/geist'
import { getManilaToday } from '../finance/sample/sampleData'
import { SampleExpensesProvider, useSampleExpenses } from '../finance/sample/sampleExpenses'
import { FinanceOverview } from '../finance/overview/FinanceOverview'
import { ExpenseGroups } from '../finance/groups/ExpenseGroups'
import { GroupWorkspace } from '../finance/groups/GroupWorkspace'
import type { GroupView } from '../finance/groups/groupView'
import './FinanceScreen.css'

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
  const { budgets } = useSampleExpenses()
  const currentMonth = today.slice(0, 7)
  const [view, setView] = useState<'overview' | 'groups' | GroupView>('overview')
  const screen = useRef<HTMLElement>(null)
  const origin = useRef<{ button: HTMLButtonElement; scrollTop: number } | null>(null)

  function openFromOverview(button: HTMLButtonElement, destination: GroupView) {
    origin.current = { button, scrollTop: button.closest('.workspace')?.scrollTop ?? 0 }
    setView(destination)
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
      <FinanceOverview today={today} hidden={view !== 'overview'} onOpen={openFromOverview} />
    </main>
  )
}
