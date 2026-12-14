export const sampleGroups = [
  { id: 'personal', name: 'Personal' },
  { id: 'household', name: 'Household' },
  { id: 'travel', name: 'Travel' },
]

export function getManilaToday(): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

export const paymentMethods = ['Cash', 'Debit card', 'Credit card', 'Bank transfer', 'Bank payment', 'Pay Later'] as const

export type SampleCategory = { groupId: string; id: string; name: string }

export const sampleCategories: SampleCategory[] = [
  { groupId: 'personal', id: 'groceries', name: 'Groceries' },
  { groupId: 'personal', id: 'transport', name: 'Transport' },
  { groupId: 'personal', id: 'utilities', name: 'Utilities' },
  { groupId: 'household', id: 'groceries', name: 'Groceries' },
  { groupId: 'household', id: 'utilities', name: 'Utilities' },
  { groupId: 'household', id: 'insurance', name: 'Insurance' },
]

export type SampleExpense = {
  id: string
  groupId: string
  date: string
  time?: string
  title: string
  categoryId: string
  categoryName: string
  merchant: string
  amountCentavos: number
  paymentMethod: typeof paymentMethods[number] | ''
  paymentProvider: string
  recurringExpenseId?: string
  spayLaterDueDay?: number
  spayLaterMonths?: number
  spayLaterCompletedOn?: string
}

export function getSampleExpenses(today: string): SampleExpense[] {
  const currentMonth = today.slice(0, 7)
  const previousMonthEnd = new Date(`${currentMonth}-01T00:00:00Z`)
  previousMonthEnd.setUTCDate(0)
  const previousMonth = previousMonthEnd.toISOString().slice(0, 7)

  function expense(
    groupId: string, date: string, title: string, categoryName: string, merchant: string,
    amountCentavos: number, paymentMethod: typeof paymentMethods[number], paymentProvider = '',
  ) {
    const categoryId = categoryName.toLowerCase()
    const id = `${groupId}-${date}-${categoryId}`
    const terms = paymentProvider === 'SPayLater' ? { spayLaterDueDay: 15, spayLaterMonths: 1 } : {}
    return { id, groupId, date, title, categoryId, categoryName, merchant, amountCentavos, paymentMethod, paymentProvider, ...terms }
  }

  return [
    expense('personal', `${currentMonth}-01`, 'Breakfast supplies', 'Groceries', 'Puregold', 32450, 'Pay Later', 'SPayLater'),
    expense('personal', `${currentMonth}-05`, 'Ride to work', 'Transport', 'Grab', 18500, 'Cash'),
    expense('personal', `${currentMonth}-10`, 'Fruit and vegetables', 'Groceries', 'Fresh Market', 22775, 'Pay Later', 'SPayLater'),
    expense('household', `${currentMonth}-01`, 'Weekly groceries', 'Groceries', 'SM Supermarket', 159950, 'Pay Later', 'SPayLater'),
    expense('household', `${currentMonth}-08`, 'Electricity bill', 'Utilities', 'Meralco', 216300, 'Bank payment', 'BDO'),
    expense('household', `${currentMonth}-25`, 'Pantry restock', 'Groceries', 'Puregold', 87325, 'Pay Later', 'SPayLater'),
    expense('personal', `${previousMonth}-01`, 'Breakfast staples', 'Groceries', 'Puregold', 29800, 'Pay Later', 'SPayLater'),
    expense('personal', `${previousMonth}-15`, 'Ride home', 'Transport', 'Grab', 21500, 'Debit card', 'BPI'),
    expense('household', `${previousMonth}-01`, 'Household groceries', 'Groceries', 'SM Supermarket', 142525, 'Pay Later', 'SPayLater'),
    expense('household', `${previousMonth}-08`, 'Electricity bill', 'Utilities', 'Meralco', 204800, 'Bank payment', 'BDO'),
  ]
}

export function newestExpenseFirst(left: SampleExpense, right: SampleExpense) {
  return right.date.localeCompare(left.date) || (right.time ?? '').localeCompare(left.time ?? '')
}

export function offsetDay(day: string, offset: number): string {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

export function getSampleBudgets(today: string) {
  const currentMonth = today.slice(0, 7)
  const previousMonth = offsetDay(`${currentMonth}-01`, -1).slice(0, 7)
  return [
    { groupId: 'personal', month: currentMonth, targetCentavos: 150000 },
    { groupId: 'personal', month: previousMonth, targetCentavos: 140000 },
    { groupId: 'household', month: previousMonth, targetCentavos: 500000 },
  ]
}

export const frequencies = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as const

export type ScheduleDraft = Pick<SampleExpense,
  'groupId' | 'categoryId' | 'title' | 'amountCentavos' | 'paymentMethod' | 'paymentProvider'
> & {
  frequency: typeof frequencies[number]
  startDate: string
  endDate: string | null
}

export type SampleSchedule = ScheduleDraft & {
  id: string
  nextDueDate: string
  status: 'ACTIVE' | 'PAUSED' | 'NEEDS_ATTENTION'
  lastPosted?: string
}

export function getSampleSchedules(today: string): SampleSchedule[] {
  function monthly(id: string, groupId: string, title: string, amountCentavos: number, offset: number): SampleSchedule {
    const startDate = offsetDay(today, offset)
    return {
      id, groupId, title, amountCentavos, startDate, nextDueDate: startDate, endDate: null,
      categoryId: 'utilities', frequency: 'MONTHLY', status: 'ACTIVE', paymentMethod: '', paymentProvider: '',
    }
  }
  return [
    monthly('mobile', 'personal', 'Mobile plan', 59900, 0),
    monthly('internet', 'household', 'Internet', 129900, 3),
    monthly('water', 'household', 'Water bill', 34500, -2),
    {
      ...monthly('insurance', 'household', 'Home insurance', 87500, -1),
      categoryId: 'insurance', status: 'NEEDS_ATTENTION', paymentMethod: 'Debit card', paymentProvider: 'BDO',
    },
  ]
}

export function getSampleBills(today: string) {
  const month = today.slice(0, 7)
  const nextMonthStart = new Date(`${month}-01T00:00:00Z`)
  nextMonthStart.setUTCMonth(nextMonthStart.getUTCMonth() + 1)
  const nextMonth = nextMonthStart.toISOString().slice(0, 7)
  return [
    { id: 1, groupId: 'personal', dueDate: `${month}-20`, paid: false, installments: [32450, 22775] },
    { id: 2, groupId: 'personal', dueDate: `${nextMonth}-20`, paid: false, installments: [32450] },
    { id: 3, groupId: 'household', dueDate: `${month}-15`, paid: false, installments: [159950, 87325] },
    { id: 4, groupId: 'household', dueDate: `${nextMonth}-15`, paid: false, installments: [159950] },
    { id: 5, groupId: 'personal', dueDate: `${month}-01`, paid: true, installments: [29800] },
  ]
}
