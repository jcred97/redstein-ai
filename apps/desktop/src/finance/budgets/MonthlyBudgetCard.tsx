import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { amount, monthLabel } from '../format'
import './MonthlyBudgetCard.css'

type BudgetProps = {
  month: string
  totalCentavos: number
  expenseCount: number
  budgetCentavos: number | null
  onSave: (value: number | null) => void
}

export function MonthlyBudgetCard({ month, totalCentavos, expenseCount, budgetCentavos, onSave }: BudgetProps) {
  const id = useId()
  const card = useRef<HTMLElement>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const cancel = useRef<HTMLButtonElement>(null)
  const [mode, setMode] = useState<'edit' | 'remove' | null>(null)
  const [error, setError] = useState('')
  const hasBudget = budgetCentavos !== null
  const monthName = monthLabel.format(new Date(`${month}-01T00:00:00Z`))
  const remaining = (budgetCentavos ?? 0) - totalCentavos
  const editLabel = hasBudget ? 'Edit budget' : 'Set Budget'
  const removing = mode === 'remove'

  useLayoutEffect(() => {
    if (!mode || !dialog.current) return
    const modal = dialog.current
    modal.showModal()
    if (mode === 'remove') cancel.current?.focus()
    else input.current?.focus()
    return () => modal.close()
  }, [mode])

  function open(nextMode: 'edit' | 'remove', button: HTMLButtonElement) {
    trigger.current = button
    setError('')
    setMode(nextMode)
  }

  function close(removed = false) {
    dialog.current?.close()
    setMode(null)
    const target = removed ? card.current : trigger.current
    target?.focus()
  }

  function save(value: number | null) {
    try {
      onSave(value)
    } catch {
      setError(value === null ? 'Unable to remove the budget. Try again.' : 'Unable to save the budget. Try again.')
      return
    }
    close(value === null)
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (removing) {
      save(null)
      return
    }
    const value = input.current?.value.trim() ?? ''
    const [pesos, fraction = ''] = value.split('.')
    const centavos = Number(pesos + fraction.padEnd(2, '0'))
    let message = ''
    if (!/^\d+(?:\.\d{1,2})?$/.test(value)) message = 'Enter a positive peso amount with at most two decimal places.'
    else if (centavos === 0) message = 'Amount must be greater than zero.'
    else if (centavos > 2_147_483_647) message = 'Amount must not exceed ₱21,474,836.47.'
    if (message) {
      setError(message)
      input.current?.focus()
      return
    }
    save(centavos)
  }

  return (
    <section className={`finance-card monthly-budget${hasBudget ? '' : ' no-target'}`} ref={card} tabIndex={-1}
      aria-label={hasBudget ? 'Monthly budget' : 'Spending summary'}>
      <div className="monthly-budget-heading">
        {hasBudget && <h2>Monthly budget</h2>}
        <div className="monthly-budget-actions">
          <button type="button" aria-haspopup="dialog" onClick={event => open('edit', event.currentTarget)}>{editLabel}</button>
          {hasBudget && <button type="button" className="budget-remove" aria-label="Remove budget"
            aria-haspopup="dialog" onClick={event => open('remove', event.currentTarget)}>Remove</button>}
        </div>
      </div>
      <dl>
        <div>
          <dt>Total spent</dt>
          <dd className="budget-spent">{amount(totalCentavos)}</dd>
          <dd className="budget-expense-count">{expenseCount} {expenseCount === 1 ? 'expense' : 'expenses'}</dd>
        </div>
        {hasBudget && <>
          <div><dt>Budget target</dt><dd>{amount(budgetCentavos)}</dd></div>
          <div><dt>{remaining < 0 ? 'Over budget' : 'Remaining'}</dt>
            <dd className={remaining < 0 ? 'budget-over' : 'budget-remaining'}>{amount(Math.abs(remaining))}</dd>
          </div>
        </>}
      </dl>
      {hasBudget ? <div className="budget-track" aria-hidden="true">
        <div style={{ width: `${Math.min(totalCentavos / budgetCentavos, 1) * 100}%` }} />
      </div> : <p>No budget set for {monthName}.</p>}
      {mode && <dialog ref={dialog} className="monthly-budget-dialog" aria-labelledby={id + '-title'}
        aria-describedby={removing ? id + '-description' : undefined}
        onCancel={event => { event.preventDefault(); close() }}>
        <h2 id={id + '-title'}>{removing ? `Remove budget for ${monthName}?` : `${editLabel} for ${monthName}`}</h2>
        <form onSubmit={submit}>
          {removing ? <p id={id + '-description'}>This removes the monthly target. Your expenses will still appear in history.</p> :
            <label>Monthly target (₱)
              <input ref={input} name="amount" type="text" inputMode="decimal" maxLength={11} required placeholder="0.00"
                defaultValue={hasBudget ? (budgetCentavos / 100).toFixed(2) : ''}
                aria-invalid={error ? true : undefined} aria-describedby={error ? id + '-error' : undefined}
                onChange={() => setError('')} />
            </label>}
          {error && <p id={id + '-error'} role="alert">{error}</p>}
          <div className="monthly-budget-actions">
            <button type="button" ref={cancel} onClick={() => close()}>Cancel</button>
            <button type="submit">{removing ? 'Remove budget' : 'Save budget'}</button>
          </div>
        </form>
      </dialog>}
    </section>
  )
}
