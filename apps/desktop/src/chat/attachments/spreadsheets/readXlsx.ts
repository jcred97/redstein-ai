import { readOfficeParts, xml } from '../../../shared/officeArchive'
import { point } from './sheetRange'
import { checkSize, maxCells, maxColumns, sheet, SheetProblem, tooLarge } from './sheetValues'
import type { Cell, Workbook } from './types'
import { cellReader, elements, enabled } from './xlsxCells'

function address(value: string) {
  const location = point(value.replaceAll('$', ''))
  if (!location) throw new Error()
  return location
}

function hidden(node: Element, size: string) {
  return enabled(node, 'hidden') || (node.hasAttribute(size) && Number(node.getAttribute(size)) <= 0)
}

function readSheet(name: string, source: Document, read: ReturnType<typeof cellReader>, cellsLeft: number) {
  const defaults = elements(source, 'sheetFormatPr')[0]
  if (defaults && (enabled(defaults, 'zeroHeight') || hidden(defaults, 'defaultColWidth') ||
      hidden(defaults, 'defaultRowHeight'))) {
    throw new SheetProblem('This worksheet hides rows or columns by default. Export the visible values as CSV.')
  }
  const hiddenRows = new Set<number>()
  const hiddenColumns = new Set<number>()
  const columnStyles = new Map<number, string>()
  for (const column of elements(source, 'col')) {
    const first = Number(column.getAttribute('min'))
    const last = Number(column.getAttribute('max'))
    if (!Number.isInteger(first) || first < 1 || !Number.isInteger(last) || last < first) throw new Error()
    const hide = hidden(column, 'width')
    const style = column.getAttribute('style')
    for (let c = first; c <= Math.min(last, maxColumns); c++) {
      if (hide) hiddenColumns.add(c)
      if (style !== null) columnStyles.set(c, style)
    }
  }

  const data = elements(source, 'sheetData')
  if (data.length !== 1) throw new Error()
  const cells = new Map<number, Cell>()
  const index = (r: number, c: number) => (r - 1) * maxColumns + c
  const masked = (r: number, c: number) => hiddenRows.has(r) || hiddenColumns.has(c)
  let rows = 0
  let columns = 1
  for (const row of elements(data[0], 'row')) {
    const r = row.hasAttribute('r') ? Number(row.getAttribute('r')) : rows + 1
    if (!Number.isInteger(r) || r <= rows) throw new Error()
    rows = r
    checkSize(rows, columns, cellsLeft)
    if (hidden(row, 'ht')) hiddenRows.add(r)
    for (const cell of elements(row, 'c')) {
      const location = address(cell.getAttribute('r') ?? '')
      if (location.row !== r) throw new Error()
      const c = location.column
      columns = Math.max(columns, c)
      checkSize(rows, columns, cellsLeft)
      const key = index(r, c)
      if (cells.has(key)) throw new Error()
      const style = row.getAttribute('s') ?? columnStyles.get(c) ?? '0'
      cells.set(key, masked(r, c) ? { kind: 'hidden' } : read(cell, style))
    }
  }

  let covered = 0
  for (const rule of [...elements(source, 'f'), ...elements(source, 'mergeCell')]) {
    const ref = rule.getAttribute('ref')
    if (!ref) continue
    const [start, end = start, extra] = ref.split(':').map(address)
    if (extra || start.row > end.row || start.column > end.column) throw new Error()
    rows = Math.max(rows, end.row)
    columns = Math.max(columns, end.column)
    checkSize(rows, columns, cellsLeft)
    covered += (end.row - start.row + 1) * (end.column - start.column + 1)
    if (covered > maxCells) throw new SheetProblem(tooLarge)
    for (let r = start.row; r <= end.row; r++) {
      for (let c = start.column; c <= end.column; c++) {
        const key = index(r, c)
        const cell = cells.get(key)
        if (rule.localName === 'mergeCell') {
          if (r !== start.row || c !== start.column) cells.set(key, { kind: 'hidden' })
        } else if (cell?.kind !== 'hidden' && cell?.kind !== 'uncached') {
          cells.set(key, { kind: !cell || cell.kind === 'blank' ? 'uncached' : 'formula' })
        }
      }
    }
  }
  return sheet(name, rows || 1, columns, (r, c) => masked(r, c) ? { kind: 'hidden' } :
    cells.get(index(r, c)) ?? { kind: 'blank' })
}

export async function readXlsx(file: File, signal?: AbortSignal): Promise<Workbook> {
  const files = await readOfficeParts(file,
    name => /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|styles\.xml|worksheets\/[^/]+\.xml)$/.test(name),
    signal)
  const book = xml(files, 'xl/workbook.xml', 'workbook')
  const links = xml(files, 'xl/_rels/workbook.xml.rels', 'Relationships')
  const targets = new Map<string, string>()
  for (const link of elements(links, 'Relationship')) {
    if (!link.getAttribute('Type')?.endsWith('/worksheet') || link.getAttribute('TargetMode') === 'External') continue
    const id = link.getAttribute('Id')
    const target = link.getAttribute('Target') ?? ''
    if (!id || targets.has(id) || !/^(?:\/xl\/)?worksheets\/[^/]+\.xml$/.test(target)) throw new Error()
    targets.set(id, target.startsWith('/') ? target.slice(1) : 'xl/' + target)
  }

  const read = cellReader(files)
  const sheets: Workbook['sheets'] = []
  const paths = new Set<string>()
  let hiddenSheets = 0
  let cellsLeft = maxCells
  for (const entry of elements(book, 'sheet')) {
    const id = Array.from(entry.attributes).find(attr => attr.localName === 'id')?.value
    const path = id && targets.get(id)
    if (!path || paths.has(path)) throw new Error()
    paths.add(path)
    const state = entry.getAttribute('state') ?? 'visible'
    if (state === 'hidden' || state === 'veryHidden') {
      hiddenSheets++
      continue
    }
    const name = entry.getAttribute('name')
    if (state !== 'visible' || !name?.trim() || /[\\/:?*[\]\x00-\x1f]/.test(name) || Array.from(name).length > 31 ||
        sheets.some(s => s.name.toLowerCase() === name.toLowerCase())) throw new Error()
    const visible = readSheet(name, xml(files, path, 'worksheet'), read, cellsLeft)
    cellsLeft -= visible.rows * visible.columns
    sheets.push(visible)
  }
  if (!sheets.length) throw new SheetProblem('No visible worksheets. Choose a workbook with a visible sheet.')
  return { sheets, hiddenSheets }
}
