import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ExpenseHistory, type ExpenseAction } from './ExpenseHistory'
import { ImportExpenses } from './ImportExpenses'
import { ExportExpenses } from './ExportExpenses'
import { date } from './format'
import type { GroupView } from './GroupWorkspace'
import { newestExpenseFirst, offsetDay, paymentMethods, type SampleExpense } from './sampleData'
import { useSampleExpenses } from './sampleExpenses'
import './GroupExpenses.css'

function providerKey(row: SampleExpense) {
  return (row.paymentMethod === 'Pay Later' ? 'later:' : 'bank:') + row.paymentProvider
}

function historyProviders(records: SampleExpense[], banks: string[], method: string) {
  const options = new Map<string, string>()
  if (!method) {
    for (const name of banks) options.set('bank:' + name, name)
  }
  for (const row of records) {
    if (row.paymentProvider && (!method || row.paymentMethod === method)) {
      options.set(providerKey(row), row.paymentProvider)
    }
  }
  return options
}

function DateField({ name, value, onChange }: {
  name: 'month' | 'day'
  value: string
  onChange: (value: string) => void
}) {
  const input = useRef<HTMLInputElement>(null)
  const month = name === 'month'
  useLayoutEffect(() => {
    if (input.current) input.current.value = value
  }, [value])

  return (
    <label>
      {month ? 'Month' : <>Day <span>(optional)</span></>}
      <input ref={input} type={month ? 'month' : 'date'} name={name} defaultValue={value}
        min={month ? '0001-01' : '0001-01-01'} max={month ? '9999-12' : '9999-12-31'}
        onChange={({ currentTarget }) => {
          if (currentTarget.validity.valid && currentTarget.value !== value) onChange(currentTarget.value)
        }} />
    </label>
  )
}

function defaultFilters(month: string) {
  return { month, day: '', through: '', category: '', merchant: '', method: '', provider: '', search: '' }
}

export type ExpenseFilters = ReturnType<typeof defaultFilters>

type Props = {
  view: GroupView
  today: string
  categories: Map<string, string>
  grouped: boolean
  onGroupedChange: (value: boolean) => void
  setFilters: (filters: ExpenseFilters) => void
  onAction: ExpenseAction
}

export function GroupExpenses({ view, today, categories, grouped, onGroupedChange, setFilters, onAction }: Props) {
  const { expenses: allExpenses, assignedBankNames } = useSampleExpenses()
  const records = allExpenses.filter(row => row.groupId === view.groupId)
  const currentMonth = today.slice(0, 7)
  const defaults = defaultFilters(currentMonth)
  const linkedId = view.expenseId
  const purchase = linkedId && records.find(row => row.id === linkedId)
  const filters = view.filters ?? (purchase ? {
    ...defaults,
    month: purchase.date.slice(0, 7),
    day: purchase.date,
    category: purchase.categoryId,
    method: purchase.paymentMethod,
    provider: purchase.paymentProvider ? providerKey(purchase) : '',
    search: purchase.title,
  } : {
    ...defaults,
    month: view.month,
    through: view.fromReport && view.month === currentMonth && offsetDay(today, 1).startsWith(currentMonth) ? today : '',
    category: view.categoryId ?? '',
    merchant: view.merchant ?? '',
  })
  const { month, day, through, category, merchant, method, provider, search } = filters
  const [typedSearch, setDraft] = useState<string>()
  const draft = typedSearch ?? search
  const [composing, setComposing] = useState(false)

  useEffect(() => {
    if (composing || draft.trim() === search) return
    const timer = window.setTimeout(() => {
      setFilters({ ...filters, search: draft.trim() })
    }, 300)
    return () => window.clearTimeout(timer)
  }, [draft, composing, filters, search, setFilters])

  const banks = assignedBankNames(view.groupId)
  const providers = historyProviders(records, banks, method)
  const query = search.toLowerCase()
  const merchantKey = merchant.trim().toLowerCase()
  const expenses = records.filter(row =>
    (!linkedId || row.id === linkedId) &&
    row.date.startsWith(day || month) && (!through || row.date <= through) &&
    (!category || row.categoryId === category) &&
    (!merchantKey || row.merchant.trim().toLowerCase() === merchantKey) &&
    (!method || row.paymentMethod === method) &&
    (!provider || providerKey(row) === provider) &&
    (row.title.toLowerCase().includes(query) || row.merchant.toLowerCase().includes(query))
  ).sort(newestExpenseFirst)

  const filtered = linkedId || month !== currentMonth || day || through || category || merchant || method || provider || search
  const empty = !records.length ? 'No expenses yet' :
    filtered ? 'No expenses match these filters' : 'No expenses this month'

  return (
    <div className="expense-history">
      <form className="expense-filters" aria-label="Expense history filters" onSubmit={event => event.preventDefault()}>
        <label>
          Search expenses
          <input type="search" name="search" placeholder="Merchant or expense title" maxLength={100}
            value={draft} onChange={event => setDraft(event.target.value)}
            onCompositionStart={() => setComposing(true)} onCompositionEnd={() => setComposing(false)} />
        </label>
        <DateField name="month" value={month} onChange={value =>
          setFilters({ ...filters, month: value, day: '', through: '' })} />
        <DateField name="day" value={day} onChange={value =>
          setFilters({ ...filters, day: value, month: value.slice(0, 7) || month, through: '' })} />
        <label>
          Category
          <select value={category} onChange={event => setFilters({ ...filters, category: event.target.value })}>
            <option value="">All Categories</option>
            {category && !categories.has(category) && <option value={category} disabled>Category unavailable</option>}
            {[...categories].sort((a, b) => a[1].localeCompare(b[1])).map(([id, name]) =>
              <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <label>
          Payment Method
          <select value={method} onChange={event => {
            const value = event.target.value
            const keepProvider = historyProviders(records, banks, value).has(provider)
            setFilters({ ...filters, method: value, provider: keepProvider ? provider : '' })
          }}>
            <option value="">All Payment Methods</option>
            {paymentMethods.map(name => <option key={name}>{name}</option>)}
          </select>
        </label>
        <label>
          Payment Provider
          <select value={provider} disabled={!providers.size && !provider}
            onChange={event => setFilters({ ...filters, provider: event.target.value })}>
            <option value="">All Providers</option>
            {provider && !providers.has(provider) && <option value={provider} disabled>Provider unavailable</option>}
            {[...providers].sort((a, b) => a[1].localeCompare(b[1])).map(([key, name]) => (
              <option key={key} value={key}>
                {key.startsWith('later:') && providers.has('bank:' + name) ? name + ' (Pay Later)' : name}
              </option>
            ))}
          </select>
        </label>
        <div>
          {through && <span>Through {date(through)}</span>}
          {merchant && (
            <button type="button" aria-label={'Remove merchant filter: ' + merchant}
              onClick={() => setFilters({ ...filters, merchant: '' })}>
              Merchant: {merchant} ×
            </button>
          )}
          <button type="button" onClick={() => {
            setDraft(search)
            setFilters({ ...filters, day: '', through: '', month: day || through ? month : month ? '' : currentMonth })
          }}>{day || through ? 'Full month' : month ? 'All months' : 'This month'}</button>
          {filtered && <button type="button" onClick={() => {
            setDraft('')
            setFilters(defaults)
          }}>Clear filters</button>}
        </div>
      </form>
      <ExpenseHistory expenses={expenses} empty={empty} month={month} day={day} through={through}
        fileActions={
          <div className="expense-file-actions">
            <ImportExpenses key={view.groupId} groupId={view.groupId} />
            <ExportExpenses groupId={view.groupId} expenses={expenses} disabled={composing || draft.trim() !== search} />
          </div>
        }
        grouped={grouped} onGroupedChange={onGroupedChange}
        filterKey={JSON.stringify(filters)} onAction={onAction} />
    </div>
  )
}
