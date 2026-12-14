import { frequencies, offsetDay, paymentMethods, type SampleExpense, type SampleSchedule, type ScheduleDraft } from './sampleData'

type Frequency = ScheduleDraft['frequency']
const maxExpensesPerRun = 500

export function validScheduleDate(day: string) {
  return /^(?!0000)\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day
}

export function recurringDateOnOrAfter(startDate: string, frequency: Frequency, cutoff: string): string {
  if (startDate >= cutoff) return startDate
  if (frequency === 'DAILY') return cutoff
  if (frequency === 'WEEKLY') {
    const elapsed = (Date.parse(cutoff) - Date.parse(startDate)) / 86_400_000
    return offsetDay(startDate, Math.ceil(elapsed / 7) * 7)
  }

  const start = new Date(startDate)
  const target = new Date(cutoff)
  function anchoredDate(month: number) {
    const day = new Date(target)
    day.setUTCMonth(month + 1, 0)
    day.setUTCDate(Math.min(start.getUTCDate(), day.getUTCDate()))
    return day.toISOString().slice(0, 10)
  }
  const yearly = frequency === 'YEARLY'
  const month = yearly ? start.getUTCMonth() : target.getUTCMonth()
  const candidate = anchoredDate(month)
  return candidate >= cutoff ? candidate : anchoredDate(month + (yearly ? 12 : 1))
}

type ScheduleContext = {
  today: string
  expenses: SampleExpense[]
  schedules: SampleSchedule[]
  categoriesFor: (groupId: string) => Map<string, string>
  providersFor: (groupId: string, method: string) => string[]
  save: (expenses: SampleExpense[], schedules: SampleSchedule[]) => void
}

export function scheduleActions({ today, expenses, schedules, categoriesFor, providersFor, save }: ScheduleContext) {
  function validPayment(rule: ScheduleDraft) {
    if (rule.paymentMethod === 'Pay Later') return false
    return !rule.paymentProvider || providersFor(rule.groupId, rule.paymentMethod).includes(rule.paymentProvider)
  }

  function checkPayment(rule: ScheduleDraft) {
    if (rule.paymentMethod === 'Pay Later') throw new TypeError('Set up Pay Later when recording an individual expense.')
    if (rule.paymentMethod && !paymentMethods.includes(rule.paymentMethod)) throw new TypeError('Choose a payment method.')
    if (!validPayment(rule)) throw new TypeError('This bank is unavailable for the selected payment method in this expense group.')
  }

  function findSchedule(groupId: string, id: string) {
    const rule = schedules.find(row => row.id === id && row.groupId === groupId)
    if (!rule) throw new TypeError('Recurring expense not found in this expense group.')
    return rule
  }

  function replaceSchedule(rule: SampleSchedule) {
    save(expenses, schedules.map(row => row.id === rule.id && row.groupId === rule.groupId ? rule : row))
  }

  function saveSchedule(draft: ScheduleDraft, id?: string) {
    const { startDate, endDate, frequency, amountCentavos } = draft
    const title = draft.title.trim()
    if (!title) throw new TypeError('Title is required')
    if (title.length > 100) throw new TypeError('Title must be 100 characters or fewer')
    if (!Number.isSafeInteger(amountCentavos) || amountCentavos < 1 || amountCentavos > 2_147_483_647) {
      throw new TypeError('Enter a positive amount up to ₱21,474,836.47.')
    }
    if (!categoriesFor(draft.groupId).has(draft.categoryId)) throw new TypeError('Choose a category from this expense group.')
    if (!frequencies.includes(frequency)) throw new TypeError('Choose a frequency.')
    if (!validScheduleDate(startDate) || (endDate !== null && !validScheduleDate(endDate))) {
      throw new TypeError('Enter a valid expense date.')
    }
    if (endDate && endDate < startDate) throw new TypeError('End date must be on or after the start date.')
    checkPayment(draft)
    if (!id) {
      save(expenses, [...schedules, { ...draft, title, id: crypto.randomUUID(), nextDueDate: startDate, status: 'ACTIVE' }])
      return
    }
    const rule = findSchedule(draft.groupId, id)
    let nextDueDate = rule.nextDueDate
    if (startDate !== rule.startDate || frequency !== rule.frequency) {
      const cutoff = rule.lastPosted && rule.lastPosted >= today ? offsetDay(rule.lastPosted, 1) : today
      nextDueDate = recurringDateOnOrAfter(startDate, frequency, cutoff)
    }
    replaceSchedule({ ...rule, ...draft, title, nextDueDate })
  }

  function changeSchedule(groupId: string, id: string, action: 'pause' | 'resume' | 'delete', backfill = false) {
    const rule = findSchedule(groupId, id)
    if (action === 'delete') {
      save(expenses, schedules.filter(row => row !== rule))
    } else if (action === 'pause' && rule.status === 'ACTIVE') {
      replaceSchedule({ ...rule, status: 'PAUSED' })
    } else if (action === 'resume' && rule.status !== 'ACTIVE') {
      checkPayment(rule)
      const nextDueDate = !backfill && rule.nextDueDate < today
        ? recurringDateOnOrAfter(rule.startDate, rule.frequency, today) : rule.nextDueDate
      replaceSchedule({ ...rule, status: 'ACTIVE', nextDueDate })
    }
  }

  function runDueExpenses(groupId: string) {
    const counts = { generated: 0, needsAttention: 0, alreadyRecorded: 0, hasCatchUpRemaining: false }
    const posted: SampleExpense[] = []
    const categories = categoriesFor(groupId)
    const next = schedules.map((rule): SampleSchedule => {
      if (rule.groupId !== groupId || rule.status !== 'ACTIVE') return rule
      let { nextDueDate, lastPosted } = rule
      while (nextDueDate <= today && (!rule.endDate || nextDueDate <= rule.endDate)) {
        if (posted.length >= maxExpensesPerRun) {
          counts.hasCatchUpRemaining = true
          break
        }
        if (lastPosted && nextDueDate <= lastPosted) {
          counts.alreadyRecorded++
        } else {
          const categoryName = categories.get(rule.categoryId)
          if (!categoryName || !validPayment(rule)) {
            counts.needsAttention++
            return { ...rule, status: 'NEEDS_ATTENTION' }
          }
          posted.push({
            id: `recurring:${rule.id}:${nextDueDate}`, recurringExpenseId: rule.id, groupId, date: nextDueDate,
            title: rule.title, merchant: '', amountCentavos: rule.amountCentavos,
            categoryId: rule.categoryId, categoryName, paymentMethod: rule.paymentMethod, paymentProvider: rule.paymentProvider,
          })
          lastPosted = nextDueDate
        }
        nextDueDate = recurringDateOnOrAfter(rule.startDate, rule.frequency, offsetDay(nextDueDate, 1))
      }
      return { ...rule, nextDueDate, lastPosted }
    })
    counts.generated = posted.length
    if (counts.generated || counts.needsAttention || counts.alreadyRecorded) save([...posted.reverse(), ...expenses], next)
    return counts
  }

  return { schedules, saveSchedule, changeSchedule, runDueExpenses }
}
