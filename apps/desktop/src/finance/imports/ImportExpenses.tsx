import { useId, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { amount } from '../format'
import { maxImportRows } from '../expenseImport'
import type { ImportSheet } from './importSheet'
import { readImportFile } from './importFiles'
import { guessColumns, importFields, previewRows, type DateOrder } from './importRows'
import { useSampleExpenses } from '../sample/sampleExpenses'
import '../ui/FinanceDialog.css'
import './ImportExpenses.css'

function label(count: number) {
  return count + (count === 1 ? ' expense' : ' expenses')
}

function display(value: string) {
  return value.length > 100 ? value.slice(0, 100) + '…' : value.trim() || '—'
}

export function ImportExpenses({ groupId }: { groupId: string }) {
  const { categoriesFor } = useSampleExpenses()
  const [open, setOpen] = useState(false)
  const [imported, setImported] = useState(0)
  const trigger = useRef<HTMLButtonElement>(null)
  const categories = categoriesFor(groupId)
  return (
    <>
      <button type="button" className="expense-file-action" ref={trigger} aria-haspopup="dialog"
        disabled={!categories.size} onClick={() => { setImported(0); setOpen(true) }}>Import Expenses</button>
      {imported > 0 && <small role="status" className="expense-import-status">{label(imported)} imported.</small>}
      {open && <ImportDialog groupId={groupId} categories={categories} onClose={count => {
        setOpen(false)
        setImported(count)
        trigger.current?.focus()
      }} />}
    </>
  )
}

function ImportDialog({ groupId, categories, onClose }: {
  groupId: string
  categories: Map<string, string>
  onClose: (count: number) => void
}) {
  const { expenses, importExpenses } = useSampleExpenses()
  const id = useId()
  const modal = useRef<HTMLDialogElement>(null)
  const previewTitle = useRef<HTMLHeadingElement>(null)
  const request = useRef(0)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const [sheets, setSheets] = useState<ImportSheet[]>([])
  const [sheetIndex, setSheetIndex] = useState(0)
  const [columns, setColumns] = useState(() => guessColumns([]))
  const [order, setOrder] = useState<DateOrder>('')
  const defaultCategory = categories.size === 1 ? [...categories.keys()][0] : ''
  const [category, setCategory] = useState(defaultCategory)
  const [preview, setPreview] = useState<ReturnType<typeof previewRows>>()
  const [selected, setSelected] = useState(new Set<number>())
  const sheet = sheets[sheetIndex]
  const headers = sheet?.rows[0]?.cells ?? []
  const count = (sheet?.rows.length ?? 1) - 1
  const usable = count > 0 && count <= maxImportRows
  const mapped = Object.values(columns).filter(Boolean)
  const distinct = mapped.length === new Set(mapped).size
  const canPreview = usable && columns.title && columns.amount && columns.date && distinct && !reading
  const chosen = preview?.rows.flatMap(row => row.expense && selected.has(row.rowNumber) ? [row.expense] : []) ?? []

  useLayoutEffect(() => {
    const dialog = modal.current!
    dialog.showModal()
    dialog.querySelector('input')?.focus()
    return () => { request.current++; dialog.close() }
  }, [])

  useLayoutEffect(() => { previewTitle.current?.focus() }, [preview])

  function resetPreview() {
    setPreview(undefined)
    setSelected(new Set())
    setError('')
  }

  function chooseSheet(index: number, available = sheets) {
    setSheetIndex(index)
    setColumns(guessColumns(available[index]?.rows[0]?.cells ?? []))
    resetPreview()
  }

  async function read(file?: File) {
    const current = ++request.current
    setSheets([])
    setCategory(defaultCategory)
    setOrder('')
    resetPreview()
    setReading(!!file)
    if (!file) return
    try {
      const available = await readImportFile(file)
      if (current !== request.current) return
      if (!available.length) return setError('This file contains no worksheets.')
      setSheets(available)
      chooseSheet(0, available)
    } catch (reason) {
      if (current === request.current) setError(reason instanceof Error ? reason.message : 'Unable to read the file.')
    } finally {
      if (current === request.current) setReading(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!preview) {
      if (!canPreview) return
      const result = previewRows(sheet, columns, order, expenses.filter(row => row.groupId === groupId))
      setPreview(result)
      setSelected(result.selected)
      return
    }
    if (!chosen.length || !categories.has(category)) return
    try {
      importExpenses(groupId, category, chosen)
    } catch (reason) {
      return setError(reason instanceof TypeError ? reason.message : 'Unable to save the expenses. Try a smaller batch.')
    }
    modal.current?.close()
    onClose(chosen.length)
  }

  function toggle(rowNumber: number, checked: boolean) {
    const next = new Set(selected)
    if (checked) next.add(rowNumber)
    else next.delete(rowNumber)
    setSelected(next)
  }

  return (
    <dialog className="expense-editor expense-import" ref={modal} aria-labelledby={id}
      onCancel={() => onClose(0)} onClick={event => { if (event.target === event.currentTarget) onClose(0) }}>
      <form onSubmit={submit}>
        <h2 id={id}>Import Expenses</h2>
        <div className="expense-fields import-fields">
          <div className="import-wide">
            <label>Expense file
              <input type="file" accept=".csv,.tsv,.xlsx,.pdf" aria-describedby={id + '-hint'}
                onChange={event => read(event.currentTarget.files?.[0])} />
            </label>
            <small id={id + '-hint'}>CSV, TSV, XLSX or a PDF statement with selectable text. Up to {maxImportRows} rows and 5 MB. Files stay on this device.</small>
          </div>
          {reading && <p role="status">Reading file…</p>}
          {sheets.length > 1 && <label className="import-wide">Worksheet
            <select value={sheetIndex} onChange={event => chooseSheet(Number(event.target.value))}>
              {sheets.map((item, index) => <option key={index} value={index}>{item.name}</option>)}
            </select>
          </label>}
          {sheet && !usable && <p className="import-wide" role="alert">
            {count > maxImportRows ? 'Split this worksheet into files with up to 500 expenses.' :
              'Choose a worksheet with a header and at least one expense.'}
          </p>}
          {usable && <>
            {sheet.pdf ? <div className="import-wide">
              <p>Review each debit against your statement. Deselect transfers or other payments you do not track as expenses.</p>
              {!!sheet.pdf.pagesWithoutText.length && <p role="status" className="import-warning">
                No selectable text on PDF pages {sheet.pdf.pagesWithoutText.join(', ')}.
              </p>}
            </div> : importFields.map(({ key, label }) => (
              <label key={key}>{label} column
                <select value={columns[key]} onChange={event => {
                  setColumns({ ...columns, [key]: event.target.value })
                  resetPreview()
                }}>
                  <option value="">{key === 'merchant' ? 'No merchant column' : 'Choose a column'}</option>
                  {headers.map((header, index) => <option key={index} value={index}>{display(header)} (column {index + 1})</option>)}
                </select>
              </label>
            ))}
            {!distinct && <p role="alert" className="import-wide">Choose a different column for each field.</p>}
            <label>Date format
              <select value={order} onChange={event => { setOrder(event.target.value as DateOrder); resetPreview() }}>
                <option value="">Automatic (flag ambiguous dates)</option>
                <option value="mdy">Month / day / year</option>
                <option value="dmy">Day / month / year</option>
              </select>
            </label>
            <label>Category for selected expenses
              <select value={category} onChange={event => { setCategory(event.target.value); setError('') }}>
                <option value="">Choose a category</option>
                {[...categories].sort((a, b) => a[1].localeCompare(b[1])).map(([key, name]) =>
                  <option key={key} value={key}>{name}</option>)}
              </select>
            </label>
          </>}
          {preview && <section className="import-wide">
            <h3 ref={previewTitle} tabIndex={-1} id={id + '-preview'}>Expense preview</h3>
            <p role="status">{selected.size} of {count} rows selected · {amount(chosen.reduce((sum, row) => sum + row.amountCentavos, 0))}</p>
            <div className="import-preview" role="region" aria-labelledby={id + '-preview'} tabIndex={0}>
              <table>
                <thead><tr><th>Add</th><th>{sheet.pdf ? 'Page' : 'Row'}</th><th>Description</th><th>Date</th><th>Amount</th></tr></thead>
                <tbody>{preview.rows.map(row => (
                  <tr key={row.rowNumber}>
                    <td><input type="checkbox" aria-label={'Import row ' + row.rowNumber} disabled={!row.expense}
                      checked={selected.has(row.rowNumber)} onChange={event => toggle(row.rowNumber, event.target.checked)} /></td>
                    <td>{row.sourcePage ?? row.rowNumber}</td>
                    <td>
                      {display(row.values.title)}
                      {row.values.merchant.trim() && <small>{display(row.values.merchant)}</small>}
                      {row.error && <small className="import-error">{row.error}</small>}
                      {row.key && preview.saved.has(row.key) && <small className="import-warning">Possible duplicate in this group</small>}
                      {row.key && preview.repeated.has(row.key) && <small className="import-warning">Similar row in this file</small>}
                    </td>
                    <td>{row.expense?.date ?? display(row.values.date)}</td>
                    <td>{row.expense ? amount(row.expense.amountCentavos) : display(row.values.amount)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          </section>}
        </div>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" onClick={() => onClose(0)}>Cancel</button>
          <button type="submit" disabled={preview ? !chosen.length || !categories.has(category) : !canPreview}>
            {preview ? 'Import ' + label(chosen.length) : 'Preview expenses'}
          </button>
        </footer>
      </form>
    </dialog>
  )
}
