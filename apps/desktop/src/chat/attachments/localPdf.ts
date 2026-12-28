import type { PDFDocumentLoadingTask, PDFPageProxy, PDFWorker, TextContent } from 'pdfjs-dist/types/src/display/api'

class PdfProblem extends Error {}

const smaller = 'Export fewer pages or paste the relevant text.'

function readBytes(file: File) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
}

async function pageText(page: PDFPageProxy, remaining: { characters: number; items: number }, signal?: AbortSignal) {
  const parts: string[] = []
  const stream: ReadableStream<TextContent> = page.streamTextContent()
  const reader = stream.getReader()
  try {
    while (true) {
      const chunk = await reader.read()
      signal?.throwIfAborted()
      if (chunk.done) return parts.join('').trim()
      for (const item of chunk.value.items) {
        if (--remaining.items < 0) throw new PdfProblem('This PDF is too complex to read. ' + smaller)
        if (!('str' in item)) continue
        if (/[\0\ufffd]/.test(item.str)) throw new Error()
        const text = item.str + (item.hasEOL ? '\n' : '')
        for (const _ of text) {
          if (--remaining.characters < 0) throw new PdfProblem('PDF text exceeds 100,000 characters. ' + smaller)
        }
        parts.push(text)
      }
    }
  } finally {
    reader.releaseLock()
    page.cleanup()
  }
}

export async function readLocalPdf(file: File, signal?: AbortSignal): Promise<string> {
  const pdf = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const workerUrl = await import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url')
  let port: Worker | undefined
  let worker: PDFWorker | undefined
  let task: PDFDocumentLoadingTask | undefined
  let pageNumber = 0
  try {
    signal?.throwIfAborted()
    const data = await readBytes(file)
    signal?.throwIfAborted()
    if (typeof Worker !== 'undefined') {
      port = new Worker(workerUrl.default, { type: 'module' })
      worker = pdf.PDFWorker.create({ port })
    }
    task = pdf.getDocument({
      data, worker, stopAtErrors: true, useWorkerFetch: false, useWasm: false,
      disableFontFace: true, verbosity: pdf.VerbosityLevel.ERRORS,
    })
    const document = await task.promise
    const permissions = await document.getPermissions()
    if (permissions && !permissions.has(pdf.PermissionFlag.COPY)) {
      throw new PdfProblem('This PDF restricts copying. Choose a copy that allows text extraction.')
    }
    if (!document.numPages) throw new PdfProblem('This PDF has no pages. Choose a PDF with selectable text.')
    if (document.numPages > 100) throw new PdfProblem('Choose a PDF with up to 100 pages. ' + smaller)

    const pages: string[] = []
    const remaining = { characters: 100_000, items: 100_000 }
    for (pageNumber = 1; pageNumber <= document.numPages; pageNumber++) {
      signal?.throwIfAborted()
      const page = await document.getPage(pageNumber)
      const label = `[PDF page ${pageNumber}]\n`
      remaining.characters -= label.length + (pageNumber > 1 ? 2 : 0)
      const text = await pageText(page, remaining, signal)
      if (!text) {
        throw new PdfProblem(`PDF page ${pageNumber} has no selectable text. It may be blank or scanned. ` + smaller)
      }
      pages.push(label + text)
    }
    return pages.join('\n\n')
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof PdfProblem) throw error
    if (error instanceof pdf.PasswordException) throw new Error('This PDF is password protected. Choose an unlocked copy.')
    if (pageNumber) throw new Error(`Could not read all the text on PDF page ${pageNumber}. ` + smaller)
    throw new Error('Could not read this PDF. Choose a valid PDF with selectable text or paste the relevant text.')
  } finally {
    await task?.destroy().catch(() => {})
    worker?.destroy()
    port?.terminate()
  }
}
