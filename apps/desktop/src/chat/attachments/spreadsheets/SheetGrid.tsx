import { useLayoutEffect, useRef, useState } from 'react'
import { columnLabel, type Bounds } from './sheetRange'
import type { Cell, Sheet } from './types'

const rowPage = 25
const columnPage = 8
const cellLabels = { blank: '', hidden: 'Hidden', formula: 'Formula', uncached: 'No saved result', unsupported: 'Unavailable' }

function cellText(cell: Cell) {
  if (!('value' in cell)) return cellLabels[cell.kind]
  return cell.value.length > 512 ? cell.value.slice(0, 512) + '…' : cell.value
}

function PageButtons({ start, size, total, axis, go }: {
  start: number; size: number; total: number; axis: 'rows' | 'columns'; go: (next: number) => void
}) {
  if (total <= size) return null
  const label = axis === 'columns' ? columnLabel : String
  return <div className="sheet-pages">
    <button type="button" aria-label={'Previous ' + axis} disabled={start === 1} onClick={() => go(start - size)}>‹</button>
    <span>{axis === 'rows' ? 'Rows' : 'Columns'} {label(start)}–{label(Math.min(start + size - 1, total))} of {label(total)}</span>
    <button type="button" aria-label={'Next ' + axis} disabled={start + size > total} onClick={() => go(start + size)}>›</button>
  </div>
}

export function SheetGrid({ sheet, bounds, onPick }: {
  sheet: Sheet; bounds?: Bounds; onPick: (address: string) => void
}) {
  const scroll = useRef<HTMLDivElement>(null)
  const [row, setRow] = useState(1)
  const [column, setColumn] = useState(1)
  const rows = Array.from({ length: Math.min(rowPage, sheet.rows - row + 1) }, (_, i) => row + i)
  const columns = Array.from({ length: Math.min(columnPage, sheet.columns - column + 1) }, (_, i) => column + i)

  const top = bounds?.top
  const left = bounds?.left
  useLayoutEffect(() => {
    if (!top || !left) return
    setRow(Math.floor((top - 1) / rowPage) * rowPage + 1)
    setColumn(Math.floor((left - 1) / columnPage) * columnPage + 1)
  }, [top, left])

  useLayoutEffect(() => {
    const grid = scroll.current!
    grid.scrollTop = 0
    grid.scrollLeft = 0
  }, [row, column])

  useLayoutEffect(() => {
    if (!top || !left) return
    const cell = scroll.current?.querySelector(`[data-address="${columnLabel(left)}${top}"]`)
    cell?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [row, column, top, left])

  return <>
    <div ref={scroll} className="sheet-grid" tabIndex={0} role="region" aria-label="Spreadsheet cells">
      <table aria-label={sheet.name} style={{ minWidth: 48 + columns.length * 130 }}>
        <thead><tr><th />{columns.map(c => <th key={c} scope="col">{columnLabel(c)}</th>)}</tr></thead>
        <tbody>
          {rows.map(r => <tr key={r}>
            <th scope="row">{r}</th>
            {columns.map(c => {
              const cell = sheet.cell(r, c)
              const address = columnLabel(c) + r
              const text = cellText(cell)
              const selected = !!bounds && r >= bounds.top && r <= bounds.bottom && c >= bounds.left && c <= bounds.right
              return <td key={c}>
                <button type="button" tabIndex={-1} data-kind={cell.kind} data-address={address} title={text}
                  aria-label={address + ' ' + (text || 'Blank')} aria-pressed={selected}
                  onClick={() => onPick(address)}>{text}</button>
              </td>
            })}
          </tr>)}
        </tbody>
      </table>
    </div>
    <div className="sheet-navigation">
      <PageButtons axis="rows" start={row} size={rowPage} total={sheet.rows} go={setRow} />
      <PageButtons axis="columns" start={column} size={columnPage} total={sheet.columns} go={setColumn} />
    </div>
  </>
}
