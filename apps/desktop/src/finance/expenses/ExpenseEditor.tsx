import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { amount, date, parseAmount } from '../format'
import { calculateSPayLaterSchedule } from '../sample/sampleBilling'
import { paymentMethods, type SampleExpense } from '../sample/sampleData'
import { ReceiptImageInput } from '../receipts/ReceiptImageInput'
import type { ReceiptSuggestions } from '../../bridge/receipts'
import '../ui/FinanceDialog.css'
import './ExpenseEditor.css'

type Props = {
  mode: 'create' | 'edit' | 'delete'
  expense?: SampleExpense
  fromBilling?: boolean
  groupId: string
  today: string
  categories: Map<string, string>
  providersFor: (method: string) => string[]
  onSave: (row: SampleExpense) => void
  onDelete: (id: string) => void
  onClose: () => void
}

function firstPayment(completion: string, dueDay: number, months: number, cents: number | string) {
  if (!completion || !dueDay || !months || typeof cents !== 'number') return
  const first = calculateSPayLaterSchedule({ completedOn: completion, dueDay, months, amountCentavos: cents })?.[0]
  if (first) return `${amount(first.amountCentavos)} due ${date(first.dueDate)}`
}

export function ExpenseEditor({ mode, expense, fromBilling, groupId, today, categories, providersFor, onSave, onDelete, onClose }: Props) {
  const id = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [title, setTitle] = useState(expense?.title ?? '')
  const [merchant, setMerchant] = useState(expense?.merchant ?? '')
  const [time, setTime] = useState(expense?.time ?? '')
  const [pesos, setPesos] = useState(expense ? (expense.amountCentavos / 100).toFixed(2) : '')
  const [day, setDay] = useState(expense?.date ?? today)
  const [method, setMethod] = useState<SampleExpense['paymentMethod']>(expense?.paymentMethod ?? (fromBilling ? 'Pay Later' : ''))
  const [provider, setProvider] = useState(expense?.paymentProvider ?? (fromBilling ? 'SPayLater' : ''))
  const [dueDay, setDueDay] = useState(expense?.spayLaterDueDay ?? 0)
  const [months, setMonths] = useState(expense?.spayLaterMonths ?? 0)
  const [completion, setCompletion] = useState(expense?.spayLaterCompletedOn ?? '')
  const deleting = mode === 'delete'
  const payLater = method === 'Pay Later'
  const usesProvider = !!method && method !== 'Cash'
  const providers = usesProvider ? providersFor(method) : []
  const previous = expense?.paymentMethod === method ? expense.paymentProvider : ''
  const showPrevious = previous && !providers.includes(previous) && (payLater || provider === previous)
  const noPayLater = payLater && !providers.length && !showPrevious
  const installments = payLater && provider === 'SPayLater'
  const cents = parseAmount(pesos)
  const estimate = installments && firstPayment(completion || day, dueDay, months, cents)
  const sortedCategories = [...categories].sort((a, b) => a[1].localeCompare(b[1]))

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    modal.querySelector<HTMLElement>(deleting ? 'button' : 'input')?.focus()
    return () => modal.close()
  }, [deleting])

  function changePaymentMethod(next: SampleExpense['paymentMethod']) {
    setMethod(next)
    if (!next || payLater || next === 'Pay Later' || !providersFor(next).includes(provider)) setProvider('')
  }

  function applySuggestion(field: keyof ReceiptSuggestions, value: string) {
    setError('')
    switch (field) {
      case 'title': return setTitle(value)
      case 'merchant': return setMerchant(value)
      case 'time': return setTime(value)
      case 'date': return setDay(value)
      case 'amount': return setPesos(value)
      case 'paymentMethod': {
        const next = paymentMethods.find(method => method === value)
        if (next) changePaymentMethod(next)
        break
      }
      case 'bank':
        if (!payLater && providers.includes(value)) setProvider(value)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try {
      if (deleting && expense) {
        onDelete(expense.id)
      } else {
        const form = new FormData(event.currentTarget)
        const categoryId = String(form.get('categoryId') ?? '')
        const categoryName = categories.get(categoryId)
        if (!title.trim()) return setError('Title is required.')
        if (typeof cents === 'string') return setError(cents)
        if (!categoryName) return setError('Select a category.')
        if (installments && !estimate) return setError('The SPayLater schedule is outside the supported date range.')
        onSave({
          id: expense?.id ?? crypto.randomUUID(), groupId, title: title.trim(), categoryId, categoryName,
          amountCentavos: cents, merchant: merchant.trim(), date: day, time: time || undefined,
          paymentMethod: method, paymentProvider: provider,
          ...(installments && {
            spayLaterDueDay: dueDay, spayLaterMonths: months, spayLaterCompletedOn: completion || undefined,
          }),
        })
      }
    } catch {
      return setError(deleting ? 'Unable to delete the expense. Please try again.' : 'Unable to save your expense. Please try again.')
    }
    onClose()
  }

  return (
    <dialog ref={dialog} className={deleting ? 'expense-editor deleting' : 'expense-editor'}
      aria-labelledby={id} aria-describedby={deleting ? id + '-description' : undefined}
      onCancel={onClose} onClick={event => {
        if (event.target === event.currentTarget) onClose()
      }}>
      <form onSubmit={submit} onChange={() => setError('')}>
        <h2 id={id}>{deleting ? 'Delete expense?' : expense ? 'Edit Expense' : 'New Expense'}</h2>
        {deleting && expense ? (
          <div className="expense-confirmation">
            <p id={id + '-description'}>This permanently removes the expense and updates your totals. This cannot be undone.</p>
            <strong>{expense.title}</strong>
            <div>{amount(expense.amountCentavos)}</div>
          </div>
        ) : (
          <div className={mode === 'create' ? 'expense-fields new-expense-fields' : 'expense-fields'}>
            <div className="expense-details">
              <label>Title
                <input name="title" required maxLength={100} value={title} onChange={event => setTitle(event.target.value)}
                  placeholder="e.g. Lunch" />
              </label>
              <label>Merchant <small>(optional)</small>
                <input name="merchant" maxLength={100} value={merchant} onChange={event => setMerchant(event.target.value)}
                  placeholder="e.g. Grab" />
              </label>
              <div>
                <label>Amount (PHP)
                  <input name="amount" inputMode="decimal" required maxLength={20} placeholder="150.75"
                    value={pesos} onChange={event => setPesos(event.target.value)} aria-describedby={id + '-amount'} />
                </label>
                <small id={id + '-amount'}>Up to two decimal places.</small>
              </div>
              <label>Category
                <select name="categoryId" required defaultValue={expense?.categoryId ?? sortedCategories[0]?.[0]}>
                  <option value="">Select a category</option>
                  {sortedCategories.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
                </select>
              </label>
              <label>Date
                <input type="date" required min="0001-01-01" max="9999-12-31" value={day}
                  onChange={event => setDay(event.target.value)} />
              </label>
              <label>Time <small>(Manila, optional)</small>
                <input type="time" name="time" value={time} onChange={event => setTime(event.target.value)} />
              </label>
              <label>Payment Method
                <select value={method} onChange={event => changePaymentMethod(event.target.value as SampleExpense['paymentMethod'])}>
                  <option value="">No payment method</option>
                  {paymentMethods.map(name => <option key={name}>{name}</option>)}
                </select>
              </label>
              <label>Payment Provider
                <select value={provider} disabled={!usesProvider || noPayLater}
                  required={payLater} onChange={event => setProvider(event.target.value)}>
                  <option value="" disabled={payLater} hidden={payLater && !noPayLater}>
                    {payLater ? noPayLater ? 'No providers enabled' : 'Select a provider'
                      : usesProvider ? 'No bank' : 'No provider'}
                  </option>
                  {showPrevious && <option disabled={!payLater} value={previous}>{previous} (previously selected)</option>}
                  {providers.map(name => <option key={name}>{name}</option>)}
                </select>
                {noPayLater && <small>Enable a provider in Payment Provider → Pay Later.</small>}
              </label>
            </div>
            {installments && (
              <div className="expense-extras">
                <label>Monthly due day
                  <select required value={dueDay || ''} onChange={event => setDueDay(Number(event.target.value))}>
                    <option value="" disabled hidden>Select a due day</option>
                    <option value="5">5th</option><option value="15">15th</option>
                  </select>
                </label>
                <label>Payment term
                  <select required value={months || ''} onChange={event => setMonths(Number(event.target.value))}>
                    <option value="" disabled hidden>Select a payment term</option>
                    <option value="1">Pay in full on first bill</option>
                    {[3, 6, 12].map(term => <option key={term} value={term}>{term} months</option>)}
                  </select>
                </label>
                <div>
                  <label>Order completed on <small aria-hidden="true">(optional)</small>
                    <input type="date" min="0001-01-01" max="9999-12-31" value={completion}
                      onChange={event => setCompletion(event.target.value)} />
                  </label>
                  <small>Leave blank to use the expense date.</small>
                </div>
                {estimate && <div role="status"><strong>Estimated first payment</strong>
                  <div>{estimate}</div><small>Purchase amount only, before interest and fees.</small>
                </div>}
              </div>
            )}
            {mode === 'create' && <ReceiptImageInput paymentMethod={method} providersFor={providersFor}
              onApply={applySuggestion} />}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" disabled={!deleting && payLater && !provider}>
            {deleting ? 'Delete expense' : expense ? 'Save changes' : 'Save expense'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
