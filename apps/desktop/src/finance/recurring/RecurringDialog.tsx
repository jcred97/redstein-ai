import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { date, parseAmount } from '../format'
import { paymentMethods, type SampleSchedule } from '../sample/sampleData'
import { useSampleExpenses } from '../sample/sampleExpenses'
import '../ui/FinanceDialog.css'
import '../ui/FinanceList.css'

export const frequencyLabels = { DAILY: 'Daily', WEEKLY: 'Weekly', MONTHLY: 'Monthly', YEARLY: 'Yearly' }

export type ScheduleAction = { mode: 'create' } |
  { mode: 'edit' | 'pause' | 'resume' | 'delete'; rule: SampleSchedule }

const prompts = {
  create: {
    title: 'New recurring expense', submit: 'Create schedule',
    description: 'Select Run due expenses to post scheduled expenses. A past start date includes missed dates.',
  },
  edit: {
    title: 'Edit recurring expense', submit: 'Save changes',
    description: 'Changes apply to future postings. Changing the frequency or start date recalculates the schedule from today.',
  },
  pause: {
    title: 'Pause recurring expense?', submit: 'Pause',
    description: 'Run due expenses will skip this schedule until you resume it.',
  },
  resume: {
    title: 'Resume recurring expense?', submit: 'Resume',
    description: 'Include this schedule next time you select Run due expenses. By default, dates before today are skipped.',
  },
  delete: {
    title: 'Delete recurring expense?', submit: 'Delete schedule',
    description: 'This removes the schedule. Any expenses it already posted stay in your history.',
  },
}

type Props = { groupId: string; today: string; action: ScheduleAction; onClose: (deleted?: boolean) => void }

export function RecurringDialog({ groupId, today, action, onClose }: Props) {
  const { categoriesFor, providersFor, saveSchedule, changeSchedule } = useSampleExpenses()
  const categories = [...categoriesFor(groupId)].sort((a, b) => a[1].localeCompare(b[1]))
  const rule = action.mode === 'create' ? undefined : action.rule
  const editing = action.mode === 'edit' || action.mode === 'create'
  const prompt = prompts[action.mode]
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [error, setError] = useState('')
  const [method, setMethod] = useState<SampleSchedule['paymentMethod']>(rule?.paymentMethod ?? '')
  const [provider, setProvider] = useState(rule?.paymentProvider ?? '')
  const usesBank = method !== '' && method !== 'Cash'
  const banks = usesBank ? providersFor(groupId, method) : []
  const unavailable = provider && !banks.includes(provider)

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    modal.querySelector<HTMLElement>(editing ? 'input' : 'button')?.focus()
    return () => modal.close()
  }, [editing])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const text = (key: string) => String(form.get(key) ?? '').trim()
    try {
      if (action.mode === 'create' || action.mode === 'edit') {
        const amountCentavos = parseAmount(text('amount'))
        if (!text('title')) return setError('Title is required.')
        if (typeof amountCentavos === 'string') return setError(amountCentavos)
        if (unavailable) return setError('Choose an available bank or select No bank.')
        saveSchedule({
          groupId, title: text('title'), amountCentavos, categoryId: text('categoryId'),
          frequency: text('frequency') as SampleSchedule['frequency'],
          startDate: text('startDate'), endDate: text('endDate') || null,
          paymentMethod: method, paymentProvider: provider,
        }, rule?.id)
      } else {
        changeSchedule(groupId, action.rule.id, action.mode, form.has('backfill'))
      }
    } catch (reason) {
      setError(reason instanceof TypeError ? reason.message : 'Unable to update the schedule. Please try again.')
      return
    }
    dialog.current?.close()
    onClose(action.mode === 'delete')
  }

  return (
    <dialog ref={dialog} className={editing ? 'expense-editor recurring-editor' : 'expense-editor category-dialog'}
      aria-labelledby={id} aria-describedby={id + '-description'} onCancel={() => onClose()}
      onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <form onSubmit={submit} onChange={() => setError('')}>
        <h2 id={id}>{prompt.title}</h2>
        <p id={id + '-description'}>{prompt.description}</p>
        {editing ? (
          <div className="expense-fields">
            <label>Title
              <input name="title" required maxLength={100} placeholder="e.g. Internet bill" defaultValue={rule?.title} />
            </label>
            <div>
              <label>Amount (PHP)
                <input name="amount" required maxLength={20} inputMode="decimal" placeholder="150.75"
                  aria-describedby={id + '-amount'} defaultValue={rule ? (rule.amountCentavos / 100).toFixed(2) : ''} />
              </label>
              <small id={id + '-amount'}>Up to two decimal places.</small>
            </div>
            <label>Category
              <select name="categoryId" required defaultValue={rule?.categoryId ?? categories[0]?.[0]}>
                <option value="">Select a category</option>
                {categories.map(([key, name]) => <option key={key} value={key}>{name}</option>)}
              </select>
            </label>
            <label className="recurring-frequency">Frequency
              <select name="frequency" defaultValue={rule?.frequency ?? 'MONTHLY'}>
                {Object.entries(frequencyLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label>Start date
              <input type="date" name="startDate" required min="0001-01-01" max="9999-12-31"
                defaultValue={rule?.startDate ?? today} />
            </label>
            <label>End date <small>(optional)</small>
              <input type="date" name="endDate" min="0001-01-01" max="9999-12-31" defaultValue={rule?.endDate ?? ''} />
            </label>
            <label>Payment Method
              <select value={method} onChange={event => {
                const next = event.target.value as SampleSchedule['paymentMethod']
                setMethod(next)
                if (!providersFor(groupId, next).includes(provider)) setProvider('')
              }}>
                <option value="">No payment method</option>
                {paymentMethods.filter(name => name !== 'Pay Later').map(name => <option key={name}>{name}</option>)}
              </select>
            </label>
            <div>
              <label>Payment Provider
                <select value={provider} disabled={!usesBank} onChange={event => setProvider(event.target.value)}
                  aria-describedby={unavailable ? id + '-bank' : undefined}>
                  <option value="">{usesBank ? 'No bank' : 'No provider'}</option>
                  {unavailable && <option value={provider} disabled>{provider} (unavailable)</option>}
                  {banks.map(name => <option key={name}>{name}</option>)}
                </select>
              </label>
              {unavailable && <small id={id + '-bank'}>Choose an available bank or select No bank.</small>}
            </div>
          </div>
        ) : rule && <>
          <strong>{rule.title}</strong>
          {action.mode === 'resume' && rule.nextDueDate < today && (
            <label className="recurring-backfill">
              <input type="checkbox" name="backfill" />
              Include missed dates starting {date(rule.nextDueDate)}
            </label>
          )}
        </>}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={() => onClose()}>Cancel</button>
          <button type="submit">{prompt.submit}</button>
        </footer>
      </form>
    </dialog>
  )
}
