import type { Unzipped } from 'fflate'
import { OfficeLimit as PreviewLimit, readOfficeParts, xml } from '../../shared/officeArchive'

export const maxRows = 200
export const maxColumns = 50
export { PreviewLimit }

function wordText(files: Unzipped) {
  const document = xml(files, 'word/document.xml', 'document')
  const parts: string[] = []
  for (const node of document.getElementsByTagName('*')) {
    if (node.localName === 't') parts.push(node.textContent ?? '')
    if (node.localName === 'tab') parts.push('\t')
    if (['br', 'cr', 'p'].includes(node.localName)) parts.push('\n')
  }
  return parts.join('').trim()
}

function workbook(files: Unzipped) {
  const book = xml(files, 'xl/workbook.xml', 'workbook')
  const relations = xml(files, 'xl/_rels/workbook.xml.rels', 'Relationships')
  const targets = new Map<string, string>()
  for (const link of relations.getElementsByTagNameNS('*', 'Relationship')) {
    const target = link.getAttribute('Target') ?? ''
    if (link.getAttribute('TargetMode') !== 'External' && link.getAttribute('Type')?.endsWith('/worksheet')) {
      targets.set(link.getAttribute('Id') ?? '', target.startsWith('/') ? target.slice(1) : 'xl/' + target)
    }
  }
  const strings = files['xl/sharedStrings.xml']
    ? Array.from(xml(files, 'xl/sharedStrings.xml', 'sst').getElementsByTagNameNS('*', 'si'), item =>
      Array.from(item.getElementsByTagNameNS('*', 't'), run => run.textContent).join(''))
    : []
  const sheets = []
  for (const sheet of book.getElementsByTagNameNS('*', 'sheet')) {
    const id = Array.from(sheet.attributes).find(attr => attr.localName === 'id')
    const path = id && targets.get(id.value)
    if (path) sheets.push({ name: sheet.getAttribute('name'), read: () => readSheet(xml(files, path, 'worksheet'), strings) })
  }
  if (!sheets.length) throw new Error()
  return sheets
}

function readSheet(sheet: Document, strings: string[]) {
  const rows: string[][] = []
  let columns = 0
  let truncated = false
  let characters = 0
  for (const cell of sheet.getElementsByTagNameNS('*', 'c')) {
    const address = /^([A-Z]{1,3})([1-9]\d*)$/.exec(cell.getAttribute('r') ?? '')
    if (!address) throw new Error()
    const row = Number(address[2])
    let column = 0
    for (const letter of address[1]) column = column * 26 + letter.charCodeAt(0) - 64
    if (row > maxRows || column > maxColumns) {
      truncated = true
      continue
    }
    const type = cell.getAttribute('t')
    const raw = cell.getElementsByTagNameNS('*', 'v')[0]?.textContent ?? ''
    const text = type === 's' ? strings[Number(raw)] ?? ''
      : type === 'inlineStr' ? Array.from(cell.getElementsByTagNameNS('*', 't'), run => run.textContent).join('')
      : type === 'b' ? (raw === '1' ? 'TRUE' : 'FALSE') : raw
    characters += text.length
    if (characters > 1_000_000) throw new PreviewLimit('This sheet contains too much text to preview.')
    columns = Math.max(columns, column)
    rows[row - 1] ??= []
    rows[row - 1][column - 1] = text
  }
  return { rows, columns, truncated }
}

export async function readOffice(file: File, format: 'docx' | 'xlsx') {
  const files = await readOfficeParts(file, name => format === 'docx' ? name === 'word/document.xml'
    : /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(name))
  return format === 'docx' ? wordText(files) : workbook(files)
}
