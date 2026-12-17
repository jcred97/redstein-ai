import { useEffect, useId, useRef, useState } from 'react'
import { amount, date } from '../format'
import { NewCategoryButton } from '../categories/GroupCategories'
import type { SampleBill } from '../sample/sampleBilling'
import type { SampleExpense } from '../sample/sampleData'
import { useSampleExpenses } from '../sample/sampleExpenses'
import './BillingTab.css'

type Props = {
  groupId: string
  today: string
  onExpense: (expense: SampleExpense) => void
  onPayLater: () => void
  onPurchase: (expense?: SampleExpense) => void
}

function BillingEmptyState({ groupId, onPayLater, onPurchase }: Pick<Props, 'groupId' | 'onPayLater' | 'onPurchase'>) {
  const { categoriesFor, providersFor, expenses } = useSampleExpenses()
  const canAdd = providersFor(groupId, 'Pay Later').includes('SPayLater')
  const unscheduled = expenses.filter(row => row.groupId === groupId && row.paymentMethod === 'Pay Later' &&
    row.paymentProvider === 'SPayLater' && (!row.spayLaterDueDay || !row.spayLaterMonths))

  return (
    <div className="billing-empty">
      <div aria-hidden="true">🧾</div>
      <strong>No bills yet</strong>
      {!categoriesFor(groupId).size ? (
        <>
          <p>Create a category for your first SPayLater purchase.</p>
          <NewCategoryButton groupId={groupId} />
        </>
      ) : (
        <>
          {unscheduled.length > 0 && <>
            <p>Choose a due day and payment term for an existing SPayLater purchase.</p>
            <ul aria-label="Purchases without a billing schedule">
              {unscheduled.map(row => (
                <li key={row.id}>
                  <div>
                    <strong>{row.title}</strong>
                    <p>{date(row.date)} · {amount(row.amountCentavos)}</p>
                  </div>
                  <button className="billing-secondary" aria-haspopup="dialog"
                    aria-label={`Finish schedule setup for ${row.title}`} onClick={() => onPurchase(row)}>
                    Finish schedule setup
                  </button>
                </li>
              ))}
            </ul>
          </>}
          {canAdd ? (
            <>
              {!unscheduled.length && <p>Add an SPayLater purchase to start its billing schedule.</p>}
              <button className="billing-primary" aria-haspopup="dialog" onClick={() => onPurchase()}>Add SPayLater purchase</button>
            </>
          ) : (
            <>
              <p>Manage which Pay Later providers you can use for new purchases.</p>
              <button className="billing-secondary" onClick={onPayLater}>Manage Pay Later providers</button>
            </>
          )}
        </>
      )}
    </div>
  )
}

function BillRow({ bill, initiallyOpen, onExpense }: {
  bill: SampleBill
  initiallyOpen: boolean
  onExpense: Props['onExpense']
}) {
  const { setBillPaid } = useSampleExpenses()
  const [open, setOpen] = useState(initiallyOpen)
  const [error, setError] = useState('')
  const id = useId()

  function togglePaid() {
    try {
      setBillPaid(bill.groupId, bill.id, !bill.paid)
      setError('')
    } catch {
      setError('Unable to update the payment status. Please try again.')
    }
  }

  return (
    <tbody>
      <tr className="billing-row">
        <th scope="row">
          <time dateTime={bill.dueDate}>{date(bill.dueDate)}</time>
        </th>
        <td className="billing-period">
          <span>SPayLater</span> ·{' '}
          <time dateTime={bill.periodStart}>{date(bill.periodStart)}</time> to{' '}
          <time dateTime={bill.periodEnd}>{date(bill.periodEnd)}</time>
        </td>
        <td className="billing-toggle">
          <button aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
            <span aria-hidden="true">{open ? '▼' : '▶'}</span>
            {open ? 'Hide' : 'Show'} installments ({bill.installments.length})
          </button>
        </td>
        <td className="billing-status">
          <div>
            <span aria-live="polite" className={bill.paid ? 'billing-paid' : undefined}>{bill.paid ? 'Paid' : 'Unpaid'}</span>
            <button className="billing-primary" onClick={togglePaid}>
              {bill.paid ? 'Mark as unpaid' : 'Mark as paid'}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </td>
        <td className="billing-total">{amount(bill.totalCentavos)}</td>
      </tr>
      <tr id={id} hidden={!open}>
        <td colSpan={5}>
          <ul>
            {bill.installments.map(({ expense, installmentNumber, amountCentavos }) => (
              <li key={expense.id}>
                <div>
                  <button className="billing-purchase" onClick={() => onExpense(expense)}>{expense.title}</button>
                  <p>Installment {installmentNumber}{expense.spayLaterMonths && ` of ${expense.spayLaterMonths}`}</p>
                </div>
                <strong>{amount(amountCentavos)}</strong>
              </li>
            ))}
          </ul>
        </td>
      </tr>
    </tbody>
  )
}

function BillSchedule({ bills, upcoming = false, onExpense }: {
  bills: SampleBill[]
  upcoming?: boolean
  onExpense: Props['onExpense']
}) {
  const id = useId()
  return (
    <section className="billing-schedule" aria-labelledby={id}>
      <h3 id={id}>{upcoming ? 'Upcoming bills' : 'Past scheduled bills'}</h3>
      {bills.length === 0 ? <p>No upcoming bills.</p> : (
        <table aria-labelledby={id}>
          <thead>
            <tr>
              <th scope="col">Due date</th>
              <th scope="col">Billing period</th>
              <th scope="col">Installments</th>
              <th scope="col">Payment status</th>
              <th scope="col">Estimated total</th>
            </tr>
          </thead>
          {bills.map((bill, index) => (
            <BillRow key={bill.id} bill={bill} initiallyOpen={upcoming && index === 0} onExpense={onExpense} />
          ))}
        </table>
      )}
    </section>
  )
}

export function BillingTab({ groupId, today, onExpense, onPayLater, onPurchase }: Props) {
  const { billsFor, categoriesFor } = useSampleExpenses()
  const bills = billsFor(groupId)
  const upcoming = bills.filter(row => row.dueDate >= today)
  const past = bills.filter(row => row.dueDate < today).reverse()
  const heading = useRef<HTMLHeadingElement>(null)
  const id = useId()
  const stage = bills.length ? 'bills' : categoriesFor(groupId).size ? 'purchase' : 'category'
  const previous = useRef(stage)

  useEffect(() => {
    if (stage !== previous.current) heading.current?.focus()
    previous.current = stage
  }, [stage])

  return (
    <section className="billing-tab" aria-labelledby={id}>
      <h2 ref={heading} tabIndex={-1} id={id}>Billing</h2>
      {bills.length ? (
        <>
          <p>Purchase amount only, before interest and fees.</p>
          <BillSchedule bills={upcoming} upcoming onExpense={onExpense} />
          {past.length > 0 && <BillSchedule bills={past} onExpense={onExpense} />}
        </>
      ) : (
        <BillingEmptyState groupId={groupId} onPayLater={onPayLater} onPurchase={onPurchase} />
      )}
    </section>
  )
}
