import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { exportExpenses, type ExportFormat } from './exportFiles'
import { amount } from '../format'
import type { SampleExpense } from '../sample/sampleData'
import '../ui/FinanceDialog.css'
import './ExportExpenses.css'

const formats = [
  ['csv', 'CSV (.csv)', 'For importing into other apps.'],
  ['pdf', 'PDF (.pdf)', 'A printable report with the expense count and total.'],
  ['xlsx', 'Excel (.xlsx)', 'A formatted spreadsheet with numeric peso amounts.'],
] as const

type Props = { expenses: SampleExpense[]; groupId: string; disabled?: boolean }

export function ExportExpenses({ expenses, groupId, disabled }: Props) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button type="button" className="expense-file-action" aria-haspopup="dialog" disabled={disabled}
        onClick={() => setOpen(true)}>Export Expenses</button>
      {open && <ExportDialog expenses={expenses} groupId={groupId} onClose={() => setOpen(false)} />}
    </>
  )
}

function ExportDialog({ expenses, groupId, onClose }: Props & { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [format, setFormat] = useState<ExportFormat>('csv')
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const total = expenses.reduce((sum, expense) => sum + expense.amountCentavos, 0)

  useLayoutEffect(() => {
    const modal = dialog.current!
    modal.showModal()
    return () => modal.close()
  }, [])

  async function download(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setError('')
    try {
      const file = await exportExpenses(expenses, format)
      if (!dialog.current?.open) return
      const url = URL.createObjectURL(file)
      const link = document.createElement('a')
      link.href = url
      link.download = 'expenses-' + groupId + '.' + format
      document.body.appendChild(link)
      try {
        link.click()
      } finally {
        link.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
      }
      onClose()
    } catch {
      setPending(false)
      setError('Unable to prepare the download. Try again or choose a different file type.')
    }
  }

  return (
    <dialog className="expense-editor export-expenses" ref={dialog} aria-labelledby={id}
      onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) onClose() }}>
      <form onSubmit={download}>
        <h2 id={id}>Export Expenses</h2>
        <p>Export all matching expenses across every page. Choose All months in the expense list to include other months.</p>
        <strong>{expenses.length} {expenses.length === 1 ? 'expense' : 'expenses'} · {amount(total)} total</strong>
        <fieldset disabled={pending}>
          <legend>File type</legend>
          {formats.map(([value, label, description]) => (
            <label key={value}>
              <input type="radio" name="format" checked={format === value} value={value}
                aria-label={label} onChange={() => setFormat(value)} />
              <span>{label}<small>{description}</small></span>
            </label>
          ))}
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" disabled={pending}>{pending ? 'Preparing download…' : 'Download'}</button>
        </footer>
      </form>
    </dialog>
  )
}
