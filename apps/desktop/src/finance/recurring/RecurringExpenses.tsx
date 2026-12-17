import { useEffect, useId, useRef, useState } from 'react'
import { amount, date } from '../format'
import { useSampleExpenses } from '../sample/sampleExpenses'
import { frequencyLabels, RecurringDialog, type ScheduleAction } from './RecurringDialog'
import '../ui/FinanceList.css'
import './RecurringExpenses.css'

const statuses = { ACTIVE: 'Active', PAUSED: 'Paused', NEEDS_ATTENTION: 'Needs attention' }
type GroupProps = { groupId: string; today: string }

export function NewRecurringButton({ groupId, today }: GroupProps) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className="new-expense">
        <button aria-haspopup="dialog" onClick={() => setOpen(true)}>+ New Recurring Expense</button>
      </div>
      {open && <RecurringDialog groupId={groupId} today={today} action={{ mode: 'create' }} onClose={() => setOpen(false)} />}
    </>
  )
}

function RunDueExpenses({ groupId }: { groupId: string }) {
  const { runDueExpenses } = useSampleExpenses()
  const [result, setResult] = useState<ReturnType<typeof runDueExpenses>>()
  const [error, setError] = useState('')

  function run() {
    try {
      setResult(runDueExpenses(groupId))
      setError('')
    } catch (reason) {
      setError(reason instanceof TypeError ? reason.message : 'Unable to run due expenses. Please try again.')
    }
  }

  return (
    <div>
      <button className="run-due" onClick={run}>Run due expenses</button>
      {error ? <p role="alert">{error}</p> : result && (
        <p role="status">
          {result.generated > 0
            ? `${result.generated} ${result.generated === 1 ? 'expense' : 'expenses'} posted.`
            : result.needsAttention || result.hasCatchUpRemaining ? 'No new expenses posted.' : 'No expenses due.'}
          {result.needsAttention > 0 && ` ${result.needsAttention} ${result.needsAttention === 1 ? 'schedule needs' : 'schedules need'} attention.`}
          {result.hasCatchUpRemaining && ' Due expenses remain. Run again to continue.'}
        </p>
      )}
    </div>
  )
}

type Props = GroupProps & { scheduleId?: string; onCategories: () => void }

export function RecurringExpenses({ groupId, today, scheduleId, onCategories }: Props) {
  const { schedules, categoriesFor } = useSampleExpenses()
  const categories = categoriesFor(groupId)
  const rows = schedules.filter(row => row.groupId === groupId)
    .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate) || a.id.localeCompare(b.id))
  const [action, setAction] = useState<ScheduleAction | null>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const target = useRef<HTMLLIElement>(null)
  const id = useId()

  useEffect(() => {
    if (!scheduleId) return
    const element = target.current ?? heading.current
    element?.focus({ preventScroll: true })
    element?.scrollIntoView?.({ block: 'nearest' })
  }, [scheduleId])

  return (
    <section className="recurring-expenses" aria-labelledby={id}>
      <div className="recurring-heading">
        <h2 id={id} ref={heading} tabIndex={-1}>Recurring expenses</h2>
        {rows.length > 0 && <RunDueExpenses key={action ? 'editing' : today + ':' + rows.length} groupId={groupId} />}
      </div>
      {rows.length === 0 ? (
        <div className="categories-empty">
          <div aria-hidden="true">🔁</div>
          <strong>No recurring expenses yet</strong>
          {categories.size ? (
            <p>Select <strong>+ New Recurring Expense</strong> to create your first schedule.</p>
          ) : (
            <>
              <p>Add a category to create a recurring expense.</p>
              <button onClick={onCategories}>Go to Categories</button>
            </>
          )}
        </div>
      ) : (
        <ul>
          {rows.map(rule => {
            const completed = rule.endDate && rule.nextDueDate > rule.endDate
            const active = rule.status === 'ACTIVE'
            const toggle = active ? 'Pause' : 'Resume'
            const details = [frequencyLabels[rule.frequency], categories.get(rule.categoryId), rule.paymentMethod, rule.paymentProvider]
            return (
              <li key={rule.id} ref={rule.id === scheduleId ? target : undefined} tabIndex={-1}>
                <div className="recurring-title">
                  <h3>{rule.title}</h3>
                  <strong>{amount(rule.amountCentavos)}</strong>
                </div>
                <p>{details.filter(Boolean).join(' · ')}</p>
                <p className="recurring-status">
                  {completed ? 'Completed' : `${statuses[rule.status]} · ${active ? 'Next due' : 'Next unposted'} ${date(rule.nextDueDate)}`}
                </p>
                {!completed && rule.status === 'NEEDS_ATTENTION' && (
                  <p className="recurring-warning">Check the bank and payment method, then resume this schedule.</p>
                )}
                <div className="category-actions">
                  <button aria-haspopup="dialog" aria-label={`Edit recurring expense: ${rule.title}`}
                    onClick={() => setAction({ mode: 'edit', rule })}>Edit</button>
                  {!completed && (
                    <button aria-haspopup="dialog" aria-label={`${toggle} recurring expense: ${rule.title}`}
                      onClick={() => setAction({ mode: active ? 'pause' : 'resume', rule })}>{toggle}</button>
                  )}
                  <button className="category-delete" aria-haspopup="dialog" aria-label={`Delete recurring expense: ${rule.title}`}
                    onClick={() => setAction({ mode: 'delete', rule })}>Delete</button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {action && <RecurringDialog groupId={groupId} today={today} action={action} onClose={deleted => {
        setAction(null)
        if (deleted) heading.current?.focus()
      }} />}
    </section>
  )
}
