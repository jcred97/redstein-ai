import { offsetDay, type SampleExpense } from './sampleData'
import { validScheduleDate } from './sampleSchedules'

type PaymentTerms = { completedOn: string; dueDay: number; months: number; amountCentavos: number }

export function calculateSPayLaterSchedule({ completedOn, dueDay, months, amountCentavos }: PaymentTerms) {
  if (!validScheduleDate(completedOn) || ![5, 15].includes(dueDay) || ![1, 3, 6, 12].includes(months) ||
    !Number.isInteger(amountCentavos) || amountCentavos < 1 || amountCentavos > 2_147_483_647) return

  const completed = new Date(completedOn)
  const cutoff = dueDay === 5 ? 25 : 5
  const firstMonth = completed.getUTCMonth() - (completed.getUTCDate() < cutoff ? 1 : 0)
  const dueOffset = dueDay === 5 ? 2 : 1

  function calendarDay(offset: number, day: number) {
    const date = new Date(completed)
    date.setUTCMonth(firstMonth + offset, day)
    return date.toISOString().slice(0, 10)
  }

  if (!validScheduleDate(calendarDay(0, cutoff)) || !validScheduleDate(calendarDay(months - 1 + dueOffset, dueDay))) return
  const share = Math.floor(amountCentavos / months)
  const remainder = amountCentavos % months
  return Array.from({ length: months }, (_, index) => ({
    periodStart: calendarDay(index, cutoff),
    periodEnd: calendarDay(index + 1, cutoff - 1),
    statementDate: calendarDay(index + 1, cutoff),
    dueDate: calendarDay(index + dueOffset, dueDay),
    installmentNumber: index + 1,
    amountCentavos: share + (index < remainder ? 1 : 0),
  }))
}

export function scheduleForExpense(expense: SampleExpense) {
  if (expense.paymentMethod !== 'Pay Later' || expense.paymentProvider !== 'SPayLater') return
  return calculateSPayLaterSchedule({
    completedOn: expense.spayLaterCompletedOn || expense.date,
    dueDay: expense.spayLaterDueDay ?? 0,
    months: expense.spayLaterMonths ?? 0,
    amountCentavos: expense.amountCentavos,
  })
}

export type SampleBill = {
  id: string
  groupId: string
  periodStart: string
  periodEnd: string
  dueDate: string
  paid: boolean
  totalCentavos: number
  installments: { expense: SampleExpense; installmentNumber: number; amountCentavos: number }[]
}

function billId(groupId: string, dueDate: string) {
  return `${groupId}:${dueDate}`
}

export function initialPaidBillIds(today: string) {
  const previousMonth = offsetDay(today.slice(0, 7) + '-01', -1).slice(0, 7)
  return [billId('personal', previousMonth + '-15')]
}

export function getSampleBills(expenses: SampleExpense[], paidBillIds: string[]): SampleBill[] {
  const bills = new Map<string, SampleBill>()
  const paid = new Set(paidBillIds)
  for (const expense of expenses) {
    const { groupId } = expense
    for (const payment of scheduleForExpense(expense) ?? []) {
      const { dueDate, periodStart, periodEnd, amountCentavos, installmentNumber } = payment
      if (amountCentavos === 0) continue
      const id = billId(groupId, dueDate)
      let bill = bills.get(id)
      if (!bill) {
        bill = { id, groupId, periodStart, periodEnd, dueDate, paid: paid.has(id), totalCentavos: 0, installments: [] }
        bills.set(id, bill)
      }
      bill.totalCentavos += amountCentavos
      bill.installments.push({ expense, installmentNumber, amountCentavos })
    }
  }
  return [...bills.values()].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
}
