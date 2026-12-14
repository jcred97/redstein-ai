import type { TextContent } from 'pdfjs-dist/types/src/display/api'
import { maxImportRows } from './importRows'
import { parseStatementRows, type StatementPage } from './statementRows'

export type ImportSheet = {
  name: string
  pdf?: { pagesWithoutText: number[] }
  rows: Array<{ rowNumber: number; cells: string[]; sourcePage?: number }>
}

function readBytes(file: File): Promise<ArrayBuffer> {
  if (file.arrayBuffer) return file.arrayBuffer()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Unable to open this file.'))
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.readAsArrayBuffer(file)
  })
}

async function readDelimited(file: File, tsv: boolean): Promise<ImportSheet> {
  const { default: Papa } = await import('papaparse')
  const bytes = new Uint8Array(await readBytes(file))
  const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le'
    : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8'
  let text: string
  try {
    text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
  } catch {
    throw new Error('Save the text file as UTF-8 CSV or TSV and try again.')
  }
  if (text.includes('\0')) throw new Error('Choose a valid CSV or TSV file.')
  const rows: ImportSheet['rows'] = []
  let rowNumber = 1
  Papa.parse<string[]>(text, {
    delimiter: tsv ? '\t' : undefined,
    delimitersToGuess: [',', ';', '\t'],
    step({ data: cells, errors }) {
      if (errors.some(error => error.type === 'Quotes')) {
        throw new Error('The text file has unmatched or invalid quotes.')
      }
      if (cells.some(cell => cell.trim())) {
        rows.push({ rowNumber, cells })
        if (rows.length > maxImportRows + 1) throw new Error('Choose a file with up to ' + maxImportRows + ' expense rows.')
      }
      rowNumber++
      for (const cell of cells) rowNumber += cell.match(/\r\n|\r|\n/g)?.length ?? 0
    },
  })
  return { name: file.name, rows }
}

async function readWorkbook(file: File): Promise<ImportSheet[]> {
  const { default: readExcel } = await import('read-excel-file/browser')
  try {
    const sheets = await readExcel(await readBytes(file), { trim: false, parseNumber: text => text })
    return sheets.map(({ sheet, data }) => ({
      name: sheet,
      rows: data.flatMap((row, index) => {
        const cells = row.map(cell => cell instanceof Date ? cell.toISOString().slice(0, 10) : String(cell ?? ''))
        return cells.some(cell => cell.trim()) ? [{ rowNumber: index + 1, cells }] : []
      }),
    }))
  } catch {
    throw new Error('This workbook could not be read. Choose a valid, unlocked .xlsx file.')
  }
}

class PdfLimit extends Error {}

async function readPages(file: File) {
  const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const data = await readBytes(file)
  const workerUrl = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  const port = typeof Worker === 'undefined' ? undefined : new Worker(workerUrl.default, { type: 'module' })
  const worker = port && pdf.PDFWorker.create({ port })
  const task = pdf.getDocument({
    data, worker, stopAtErrors: true, useWasm: false, disableFontFace: true, verbosity: pdf.VerbosityLevel.ERRORS,
  })
  try {
    const document = await task.promise
    if (document.numPages > 30) throw new PdfLimit('Choose a PDF with up to 30 pages.')
    const pages: StatementPage[] = []
    let itemsLeft = 30_000
    let charactersLeft = 1_000_000
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      const page = await document.getPage(pageNumber)
      const viewport = page.getViewport({ scale: 1 })
      const items: StatementPage['items'] = []
      const stream: ReadableStream<TextContent> = page.streamTextContent()
      const reader = stream.getReader()
      try {
        while (true) {
          const chunk = await reader.read()
          if (chunk.done) break
          for (const item of chunk.value.items) {
            itemsLeft--
            if ('str' in item) charactersLeft -= item.str.length
            if (itemsLeft < 0 || charactersLeft < 0) throw new PdfLimit('This PDF contains too much text. Import fewer pages.')
            if (!('str' in item) || !item.str.trim()) continue
            const [a, b, , , x, y] = pdf.Util.transform(viewport.transform, item.transform)
            if (a <= 0 || Math.abs(b) > a / 5) continue
            const width = item.width * viewport.userUnit
            const height = item.height * viewport.userUnit
            if ([x, y, width, height].every(Number.isFinite)) items.push({ text: item.str, x, y, width, height })
          }
        }
      } finally {
        reader.releaseLock()
        page.cleanup()
      }
      pages.push({ pageNumber, items })
    }
    return pages
  } catch (error) {
    if (error instanceof PdfLimit) throw error
    if (error instanceof pdf.PasswordException) throw new Error('This PDF is password protected. Choose an unlocked copy.')
    throw new Error('This PDF could not be read. Choose a valid bank statement PDF with selectable text.')
  } finally {
    await task.destroy().catch(() => {})
    worker?.destroy()
    port?.terminate()
  }
}

export async function readImportFile(file: File): Promise<ImportSheet[]> {
  if (!file.size) throw new Error('The file is empty.')
  if (file.size > 5 * 1024 * 1024) throw new Error('Choose a file up to 5 MB.')
  const extension = file.name.toLowerCase().split('.').pop()
  let sheets: ImportSheet[]
  if (extension === 'csv' || extension === 'tsv') {
    sheets = [await readDelimited(file, extension === 'tsv')]
  } else if (extension === 'xlsx') {
    sheets = await readWorkbook(file)
  } else if (extension === 'pdf') {
    const pages = await readPages(file)
    const pagesWithoutText = pages.filter(page => !page.items.length).map(page => page.pageNumber)
    sheets = [{ name: file.name, pdf: { pagesWithoutText }, rows: parseStatementRows(pages) }]
  } else {
    throw new Error('Choose a .csv, .tsv, .xlsx, or .pdf file.')
  }
  if (!sheets.some(sheet => sheet.rows.length)) throw new Error('The file has no rows to import.')
  return sheets
}
