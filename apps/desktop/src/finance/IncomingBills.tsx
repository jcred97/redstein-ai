import { useId } from 'react'
import { amount, date } from './format'
import { getSampleBills } from './sampleData'
import './IncomingBills.css'

type Props = { groupId: string; today: string; onBilling?: () => void }

export function IncomingBills({ groupId, today, onBilling }: Props) {
  const headingId = useId()
  const bills = getSampleBills(today)
    .filter(bill => bill.groupId === groupId && !bill.paid && bill.installments.length > 0)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.id - b.id)

  return (
    <section className="finance-card incoming-bills" aria-labelledby={headingId}>
      <div className="incoming-bills-heading">
        <h2 id={headingId}>{onBilling ? 'Incoming bills' : 'Billing'}</h2>
        {onBilling && <button type="button" onClick={onBilling}>View billing</button>}
      </div>
      {bills.length === 0 ? <p>No unpaid bills.</p> : <>
        <p>Unpaid bills across all months. Amounts exclude interest and fees.</p>
        <ul>
          {bills.map(bill => (
            <li key={bill.id}>
              <span>Due <time dateTime={bill.dueDate}>{date(bill.dueDate)}</time></span>
              <strong>{amount(bill.installments.reduce((total, centavos) => total + centavos, 0))}</strong>
            </li>
          ))}
        </ul>
      </>}
    </section>
  )
}
