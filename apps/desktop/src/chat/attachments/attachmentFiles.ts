import type { Attachment, DraftAttachment } from '../../bridge/attachments'
import type { SelectRange } from './spreadsheets/useSpreadsheetSelection'

const imageFormats = new Map([
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['webp', 'image/webp'],
])
const textFormats = new Map([
  ['txt', 'text/plain'], ['md', 'text/markdown'], ['csv', 'text/csv'], ['json', 'application/json'],
])
const documentFormats = new Map([
  ['pdf', 'application/pdf'], ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
])
const localFormats = new Map([
  ...textFormats, ...documentFormats,
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ...imageFormats,
])
const formats = new Map([...imageFormats, ...documentFormats, ...textFormats])

export const acceptedFiles = Array.from(formats.keys(), extension => '.' + extension).join(',')
export const acceptedLocalFiles = Array.from(localFormats.keys(), extension => '.' + extension).join(',')
export const acceptedImages = Array.from(imageFormats.keys(), extension => '.' + extension).join(',')
export type Destination = 'api' | 'local' | 'chatgpt'
type FileReview = { signal: AbortSignal; selectRange: SelectRange }

export function bytes(file: Attachment) {
  const binary = atob(file.data)
  const result = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) result[index] = binary.charCodeAt(index)
  return result
}

export function previewText(file: DraftAttachment) {
  if ('image' in file) return file.printedText ?? null
  if ('selection' in file) return file.preview.text
  if ('extractedText' in file) return file.extractedText
  if (!file.mime.startsWith('text/') && file.mime !== 'application/json') return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes(file))
  } catch {
    throw new Error(`Save ${file.name} as UTF-8 text and try again.`)
  }
}

async function readFile(file: File, destination: Destination, review?: FileReview): Promise<DraftAttachment | null> {
  const signal = review?.signal
  if (Array.from(file.name).length > 255) throw new Error('File names must be 255 characters or fewer.')
  if (destination === 'local' && /[\\/:\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(file.name)) {
    throw new Error('Remove path separators, colons and control characters from the file name.')
  }
  const extension = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase()
  const allowed = destination === 'local' ? localFormats : destination === 'chatgpt' ? imageFormats : formats
  const mime = allowed.get(extension)
  if (!mime || !file.name.includes('.')) {
    if (destination === 'chatgpt') throw new Error('Choose a PNG, JPEG or WebP image for ChatGPT.')
    if (destination === 'local') throw new Error('Choose PNG, JPEG, WebP, PDF, DOCX, XLSX, TXT, MD, CSV or JSON files for local chat.')
    throw new Error('Choose PNG, JPEG, WebP, PDF, DOCX, TXT, MD, CSV or JSON files.')
  }
  if (destination === 'chatgpt' && (!file.name.slice(0, file.name.lastIndexOf('.')).trim() ||
      /[\\/:*?"<>|\p{C}]|[^\S ]/u.test(file.name))) {
    throw new Error('Choose an image with a valid file name and no folder path.')
  }
  if (!file.size) throw new Error(file.name + ' is empty.')
  const spreadsheet = extension === 'csv' || extension === 'xlsx'
  if (destination === 'chatgpt' || (destination === 'local' && (imageFormats.has(extension) || documentFormats.has(extension) || spreadsheet))) {
    try {
      if (imageFormats.has(extension)) {
        const { readLocalImage } = await import('./images/readLocalImage')
        signal?.throwIfAborted()
        const prepared = await readLocalImage(file, mime, signal)
        if (destination === 'local') return prepared
        const { image, width, height } = prepared
        return { name: file.name, mime, size: file.size, image, width, height, forChatGPT: true }
      }
      if (spreadsheet) {
        const { readWorkbook } = await import('./spreadsheets/readWorkbook')
        signal?.throwIfAborted()
        const workbook = await readWorkbook(file, signal)
        if (!review) throw new Error('Choose a spreadsheet range before attaching.')
        return await review.selectRange({ name: file.name, mime, size: file.size }, workbook, review.signal)
      }
      const extract = extension === 'pdf'
        ? (await import('./localPdf')).readLocalPdf
        : (await import('./localDocx')).readLocalDocx
      signal?.throwIfAborted()
      return { name: file.name, mime, size: file.size, extractedText: await extract(file, signal) }
    } catch (error) {
      signal?.throwIfAborted()
      const message = error instanceof Error ? error.message : 'Could not read this file.'
      throw new Error(file.name + ' — ' + message)
    }
  }
  return new Promise<Attachment>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.onload = () => resolve({ name: file.name, mime, size: file.size, data: String(reader.result).split(',')[1] })
    reader.readAsDataURL(file)
  })
}

const maxAttachmentBytes = 10 * 1024 * 1024

export function attachmentLimit(all: { size: number }[], destination: Destination = 'api') {
  if (all.length > 4) return 'Attach up to 4 files per message.'
  if (all.reduce((size, file) => size + file.size, 0) > maxAttachmentBytes) {
    return destination === 'api' ? 'Attachments must total 10 MB or less.' : 'Attachments must total 10 MiB or less.'
  }
  return ''
}

export function addFiles(previous: Attachment[], files: File[]): Promise<Attachment[]>
export function addFiles(previous: DraftAttachment[], files: File[], destination: Destination, review?: FileReview): Promise<DraftAttachment[]>
export async function addFiles(previous: DraftAttachment[], files: File[], destination: Destination = 'api', review?: FileReview) {
  const limit = attachmentLimit([...previous, ...files], destination)
  if (limit) throw new Error(limit)
  const additions = []
  for (const file of files) {
    review?.signal.throwIfAborted()
    const addition = await readFile(file, destination, review)
    if (!addition) return previous
    additions.push(addition)
  }
  review?.signal.throwIfAborted()
  return combineAttachments(previous, additions, destination)
}

export function combineAttachments<T extends DraftAttachment>(previous: T[], files: T[], destination: Destination = 'api') {
  const attachments = [...previous, ...files]
  const limit = attachmentLimit(attachments, destination)
  if (limit) throw new Error(limit)
  const preparedBytes = attachments.reduce((sum, file) => sum + ('image' in file ? file.image.size : file.size), 0)
  if (preparedBytes > maxAttachmentBytes) {
    throw new Error('Preparing the images brings the attachments over 10 MiB. Choose smaller images or remove a file.')
  }
  let payloadBytes = preparedBytes
  let characters = 0
  for (const file of attachments) {
    if (destination === 'chatgpt') {
      if (!('forChatGPT' in file)) throw new Error('Choose images for this ChatGPT message.')
      continue
    }
    if ('forChatGPT' in file) throw new Error('Remove ChatGPT images before attaching files for another connection.')
    if ('image' in file) {
      if (destination !== 'local') throw new Error('Remove local image previews before attaching files for another connection.')
      if (file.printedText == null) continue
      if (/[\uD800-\uDFFF]/u.test(file.printedText)) throw new Error('Check the printed text for invalid characters.')
      payloadBytes += new TextEncoder().encode(file.printedText).length - file.image.size
    }
    const text = previewText(file)
    if (destination === 'local') {
      if (text === null || text.includes('\0')) throw new Error('Choose UTF-8 text files without NUL characters.')
      if (!text.trim()) throw new Error(file.name + ' contains no text.')
    }
    if (text !== null) {
      for (const _ of text) {
        if (++characters > 100_000) throw new Error('Choose fewer files or shorten the text to 100,000 characters or fewer.')
      }
    }
  }
  if (payloadBytes > maxAttachmentBytes) throw new Error('Attachments must total 10 MiB or less. Shorten the text or remove a file.')
  return attachments
}
