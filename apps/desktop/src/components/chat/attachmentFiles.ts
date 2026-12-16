export type Attachment = { name: string; mime: string; size: number; data: string }
export type AttachmentInfo = Omit<Attachment, 'data'>

const formats = new Map([
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['webp', 'image/webp'],
  ['pdf', 'application/pdf'], ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['txt', 'text/plain'], ['md', 'text/markdown'], ['csv', 'text/csv'], ['json', 'application/json'],
])

export const acceptedFiles = Array.from(formats.keys(), extension => '.' + extension).join(',')

export function bytes(file: Attachment) {
  const binary = atob(file.data)
  const result = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index++) result[index] = binary.charCodeAt(index)
  return result
}

export function previewText(file: Attachment) {
  if (!file.mime.startsWith('text/') && file.mime !== 'application/json') return null
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes(file))
  } catch {
    throw new Error(`Save ${file.name} as UTF-8 text and try again.`)
  }
}

function readFile(file: File) {
  return new Promise<Attachment>((resolve, reject) => {
    if (Array.from(file.name).length > 255) throw new Error('File names must be 255 characters or fewer.')
    const extension = file.name.split('.').pop()?.toLowerCase()
    const mime = extension && formats.get(extension)
    if (!mime || !file.name.includes('.')) throw new Error('Choose PNG, JPEG, WebP, PDF, DOCX, TXT, MD, CSV or JSON files.')
    if (!file.size) throw new Error(`${file.name} is empty.`)
    const reader = new FileReader()
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`))
    reader.onload = () => resolve({ name: file.name, mime, size: file.size, data: String(reader.result).split(',')[1] })
    reader.readAsDataURL(file)
  })
}

export function attachmentLimit(all: { size: number }[]) {
  if (all.length > 4) return 'Attach up to 4 files per message.'
  if (all.reduce((size, file) => size + file.size, 0) > 10 * 1024 * 1024) {
    return 'Attachments must total 10 MB or less.'
  }
  return ''
}

export async function addFiles(previous: Attachment[], files: File[]) {
  const limit = attachmentLimit([...previous, ...files])
  if (limit) throw new Error(limit)
  return combineAttachments(previous, await Promise.all(files.map(readFile)))
}

export function combineAttachments(previous: Attachment[], files: Attachment[]) {
  const attachments = [...previous, ...files]
  const limit = attachmentLimit(attachments)
  if (limit) throw new Error(limit)
  let characters = 0
  for (const file of attachments) {
    const text = previewText(file)
    if (text !== null) {
      for (const _ of text) {
        if (++characters > 100_000) throw new Error('Text files must total 100,000 characters or fewer.')
      }
    }
  }
  return attachments
}
