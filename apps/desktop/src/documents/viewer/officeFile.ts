import { unzipSync, type Unzipped } from 'fflate'

const mib = 1024 * 1024
export const maxRows = 200
export const maxColumns = 50
export class PreviewLimit extends Error {}

function extract(bytes: Uint8Array, format: 'docx' | 'xlsx') {
  let total = 0
  let entries = 0
  return unzipSync(bytes, {
    filter({ name, originalSize, size }) {
      total += Math.max(size, originalSize)
      const needed = format === 'docx' ? name === 'word/document.xml'
        : /^xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(name)
      if (++entries > 2000 || total > 32 * mib || (needed && originalSize > 4 * mib)) {
        throw new PreviewLimit('This Office file is too large to preview after decompression.')
      }
      return needed
    },
  })
}

function xml(files: Unzipped, name: string, root: string) {
  if (!files[name]) throw new Error()
  const source = new TextDecoder('utf-8', { fatal: true }).decode(files[name])
  if (/<!DOCTYPE/i.test(source)) throw new Error()
  const document = new DOMParser().parseFromString(source, 'application/xml')
  if (document.documentElement.localName !== root || document.querySelector('parsererror')) throw new Error()
  return document
}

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
  const bytes = await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
  const files = extract(bytes, format)
  return format === 'docx' ? wordText(files) : workbook(files)
}
