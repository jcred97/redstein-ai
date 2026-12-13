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

export function getSampleExpenses(today: string) {
  const currentMonth = today.slice(0, 7)
  const previousMonthEnd = new Date(`${currentMonth}-01T00:00:00Z`)
  previousMonthEnd.setUTCDate(0)
  const previousMonth = previousMonthEnd.toISOString().slice(0, 7)

  function expense(groupId: string, date: string, categoryName: string, merchant: string, amountCentavos: number) {
    const categoryId = categoryName.toLowerCase()
    const id = `${groupId}-${date}-${categoryId}`
    return { id, groupId, date, categoryId, categoryName, merchant, amountCentavos }
  }

  return [
    expense('personal', `${currentMonth}-01`, 'Groceries', 'Puregold', 32450),
    expense('personal', `${currentMonth}-05`, 'Transport', 'Grab', 18500),
    expense('personal', `${currentMonth}-10`, 'Groceries', 'Fresh Market', 22775),
    expense('household', `${currentMonth}-01`, 'Groceries', 'SM Supermarket', 159950),
    expense('household', `${currentMonth}-08`, 'Utilities', 'Meralco', 216300),
    expense('household', `${currentMonth}-25`, 'Groceries', 'Puregold', 87325),
    expense('personal', `${previousMonth}-01`, 'Groceries', 'Puregold', 29800),
    expense('personal', `${previousMonth}-15`, 'Transport', 'Grab', 21500),
    expense('household', `${previousMonth}-01`, 'Groceries', 'SM Supermarket', 142525),
    expense('household', `${previousMonth}-08`, 'Utilities', 'Meralco', 204800),
  ]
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

export function getSampleSchedules(today: string) {
  return [
    { id: 'mobile', groupId: 'personal', title: 'Mobile plan', amountCentavos: 59900, nextDueDate: today, blocked: false },
    { id: 'internet', groupId: 'household', title: 'Internet', amountCentavos: 129900, nextDueDate: offsetDay(today, 3), blocked: false },
    { id: 'water', groupId: 'household', title: 'Water bill', amountCentavos: 34500, nextDueDate: offsetDay(today, -2), blocked: false },
    { id: 'insurance', groupId: 'household', title: 'Home insurance', amountCentavos: 87500, nextDueDate: offsetDay(today, -1), blocked: true },
  ]
}
