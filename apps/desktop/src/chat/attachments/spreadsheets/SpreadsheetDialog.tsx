import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { AttachmentInfo, SheetAttachment, SheetPreview, SheetSelection } from '../../../bridge/attachments'
import { Dialog } from '../../../shared/ui/Dialog'
import { reviewRange } from './sheetRange'
import { SheetGrid } from './SheetGrid'
import type { Workbook } from './types'
import './SpreadsheetDialog.css'

type SpreadsheetDialogProps = {
  file: AttachmentInfo
  workbook: Workbook
  onSelect: (selection: SheetSelection, preview: SheetPreview) => void
  onCancel: () => void
}

function useSheetPreview({ name, mime, size }: AttachmentInfo, selection?: SheetSelection) {
  const request = useMemo(() => selection && { name, mime, size, selection }, [name, mime, size, selection])
  const [checked, setChecked] = useState<{ request: SheetAttachment; result: SheetPreview | { error: string } }>()
  useEffect(() => {
    if (!request) return
    let current = true
    async function check(input: SheetAttachment) {
      try {
        const result = await window.previewLocalSheet(input)
        if (current) setChecked({ request: input, result })
      } catch {
        if (current) setChecked({ request: input, result: { error: 'Could not check the selected range. Select it again.' } })
      }
    }
    void check(request)
    return () => { current = false }
  }, [request])
  return checked && checked.request === request ? checked.result : undefined
}

export function SpreadsheetDialog({ file, workbook, onSelect, onCancel }: SpreadsheetDialogProps) {
  const title = useId()
  const help = useId()
  const input = useRef<HTMLInputElement>(null)
  const [sheetIndex, setSheetIndex] = useState(0)
  const [range, setRange] = useState('')
  const [anchor, setAnchor] = useState('')
  const sheet = workbook.sheets[sheetIndex]
  const { selection, error, bounds } = useMemo(() => reviewRange(sheet, range), [sheet, range])
  const result = useSheetPreview(file, selection)
  const message = error ?? (result && 'error' in result ? result.error : undefined)
  const preview = result && 'text' in result ? result : undefined

  function pick(address: string) {
    setRange(anchor ? anchor + ':' + address : address)
    setAnchor(anchor ? '' : address)
  }

  return createPortal(
    <Dialog className="spreadsheet-dialog" aria-labelledby={title} initialFocus={input} onCancel={onCancel}>
      <h2 id={title}>Choose a spreadsheet range</h2>
      <p className="sheet-filename" dir="auto">{file.name}</p>
      <div className="sheet-controls">
        <label>Sheet
          <select name="sheet" value={sheetIndex} disabled={workbook.sheets.length === 1} onChange={event => {
            setSheetIndex(Number(event.target.value))
            setRange('')
            setAnchor('')
          }}>
            {workbook.sheets.map((item, index) => <option key={index} value={index}>{item.name}</option>)}
          </select>
        </label>
        <label>Range
          <input ref={input} name="range" value={range} placeholder="B2:B25" autoComplete="off" spellCheck={false}
            aria-describedby={help} aria-invalid={!!message} onChange={event => {
              setAnchor('')
              setRange(event.target.value)
            }} />
        </label>
      </div>
      <p id={help}>Type a range or click its first and last cells. Select only numbers to get a total.</p>
      {workbook.hiddenSheets > 0 && <p>{workbook.hiddenSheets} hidden {workbook.hiddenSheets === 1 ? 'sheet' : 'sheets'} excluded.</p>}
      <SheetGrid key={sheetIndex} sheet={sheet} bounds={bounds} onPick={pick} />
      {message ? <p role="alert">{message}</p> :
        <output className="sheet-total">
          {selection && preview ? <>
            <strong>{selection.sheet}!{selection.range}</strong>
            {preview.total !== undefined
              ? <span>Local total <b>{preview.total}</b></span>
              : <span>Values only. Text or blanks prevent a reliable total.</span>}
          </> : selection ? 'Checking range…' : 'Only the selected cells will be attached to this message.'}
        </output>}
      <footer>
        <button type="button" onClick={onCancel}>Cancel</button>
        <button type="button" className="attach-range" disabled={!selection || !preview}
          onClick={() => { if (selection && preview) onSelect(selection, preview) }}>Attach range</button>
      </footer>
    </Dialog>, document.body
  )
}
