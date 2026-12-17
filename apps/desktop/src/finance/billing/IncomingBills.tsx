import { useId } from 'react'
import { amount, date } from '../format'
import { useSampleExpenses } from '../sample/sampleExpenses'
import './IncomingBills.css'

type Props = { groupId: string; onBilling: () => void }

export function IncomingBills({ groupId, onBilling }: Props) {
  const headingId = useId()
  const { billsFor } = useSampleExpenses()
  const bills = billsFor(groupId).filter(bill => !bill.paid)

  return (
    <section className="finance-card incoming-bills" aria-labelledby={headingId}>
      <div className="incoming-bills-heading">
        <h2 id={headingId}>Incoming bills</h2>
        <button type="button" onClick={onBilling}>View billing</button>
      </div>
      {bills.length === 0 ? <p>No unpaid bills.</p> : <>
        <p>Unpaid bills across all months. Amounts exclude interest and fees.</p>
        <ul>
          {bills.map(bill => (
            <li key={bill.id}>
              <span>Due <time dateTime={bill.dueDate}>{date(bill.dueDate)}</time></span>
              <strong>{amount(bill.totalCentavos)}</strong>
            </li>
          ))}
        </ul>
      </>}
    </section>
  )
}
