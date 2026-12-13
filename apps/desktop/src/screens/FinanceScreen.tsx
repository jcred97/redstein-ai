import { useLayoutEffect, useRef, useState } from 'react'
import '@fontsource-variable/geist'
import { getManilaToday, sampleGroups } from '../finance/sampleData'
import { FinanceSummary } from '../finance/FinanceSummary'
import { ExpenseHistory, type CategoryHistory } from '../finance/ExpenseHistory'
import './FinanceScreen.css'

function validMonth(value: string) {
  return /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/.test(value)
}

export function FinanceScreen() {
  const today = getManilaToday()
  const currentMonth = today.slice(0, 7)
  const [month, setMonth] = useState(currentMonth)
  const [selectedIds, setSelectedIds] = useState<string[]>([sampleGroups[0].id])
  const included = sampleGroups.filter(group => selectedIds.includes(group.id))
  const [history, setHistory] = useState<CategoryHistory | null>(null)
  const origin = useRef<{ button: HTMLButtonElement; scrollTop: number } | null>(null)

  function openCategory(details: CategoryHistory, button: HTMLButtonElement) {
    origin.current = { button, scrollTop: button.closest('.workspace')?.scrollTop ?? 0 }
    setHistory(details)
  }

  useLayoutEffect(() => {
    if (!origin.current) return
    const { button, scrollTop } = origin.current
    const workspace = button.closest('.workspace')
    if (workspace) workspace.scrollTop = history ? 0 : scrollTop
    if (!history) {
      button.focus({ preventScroll: true })
      origin.current = null
    }
  }, [history])

  function toggleGroup(id: string, checked: boolean) {
    setSelectedIds(ids => checked ? [...ids, id] : ids.filter(value => value !== id))
  }

  return (
    <main className="finance-screen" aria-label="Finance">
      {history && <ExpenseHistory history={history} onBack={() => setHistory(null)} />}
      <div className="finance-frame" hidden={!!history}>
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
                {sampleGroups.map(group => (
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
            <h2>No expense groups selected</h2>
            <p>Select at least one group to see spending totals and activity.</p>
          </section>
        ) : (
          <>
            <section className="finance-included" aria-label="Included expense groups">
              Included groups
              <ul>{included.map(group => <li key={group.id}>{group.name}</li>)}</ul>
            </section>
            <FinanceSummary today={today} month={month} selectedIds={selectedIds} onCategory={openCategory} />
          </>
        )}
      </div>
    </main>
  )
}
