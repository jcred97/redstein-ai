const { types } = require('node:util')
const { validLocalImage } = require('./local-image.cjs')
const { formatSelection } = require('./local-sheet.cjs')

const maxBytes = 10 * 1024 * 1024
const localTypes = new Map([
  ['png', 'image/png'], ['jpg', 'image/jpeg'], ['jpeg', 'image/jpeg'], ['webp', 'image/webp'],
  ['txt', 'text/plain'], ['md', 'text/markdown'], ['csv', 'text/csv'], ['json', 'application/json'],
  ['pdf', 'application/pdf'], ['docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
])

const documentLabels = new Map([['pdf', '[PDF page 1]\n'], ['docx', '[DOCX body]\n']])

function previewLocalSheet(file) {
  return decodeLocalFiles([file], undefined, true)
}

function decodeLocalFiles(files, nativeImage, preview = false) {
  if (!Array.isArray(files) || !files.length || files.length > 4) {
    return { error: 'Choose up to 4 files for this local message.' }
  }
  const invalid = { error: 'Check the attached files and choose them again.' }
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const localFiles = []
  let sourceBytes = 0
  let preparedBytes = 0
  let characters = 0
  for (const file of files) {
    if (!file || typeof file !== 'object' || Array.isArray(file) || Object.keys(file).length !== 4) return invalid
    const { name, mime, size, data } = file
    if (typeof name !== 'string' || !name.isWellFormed() || !/^[^\\/:\x00-\x1f\x7f-\x9f\u2028\u2029]{1,255}$/u.test(name)) return invalid
    const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
    if (!name.includes('.') || typeof mime !== 'string' || localTypes.get(extension) !== mime) {
      return { error: 'Choose PNG, JPEG, WebP, PDF, DOCX, XLSX, CSV, TXT, MD or JSON files for local chat.' }
    }
    if (!Number.isSafeInteger(size) || size < 1) return invalid
    const label = documentLabels.get(extension)
    const sheet = extension === 'xlsx' || extension === 'csv'
    const field = mime.startsWith('image/')
      ? (Object.hasOwn(file, 'printedText') ? 'printedText' : 'image')
      : sheet ? 'selection' : label ? 'extractedText' : 'data'
    if (!['name', 'mime', 'size', field].every(key => Object.hasOwn(file, key))) return invalid
    const image = field === 'image'
    const printed = field === 'printedText'
    if (image && (preview || !types.isUint8Array(file.image) || !file.image.byteLength ||
        types.isSharedArrayBuffer(file.image.buffer))) return invalid
    if (printed && typeof file.printedText !== 'string') return invalid
    sourceBytes += size
    preparedBytes += image ? file.image.byteLength : printed ? Buffer.byteLength(file.printedText) : size
    if (sourceBytes > maxBytes || preparedBytes > maxBytes) return { error: 'Attachments must total 10 MiB or less.' }
    if (image) {
      localFiles.push({ name, mime: mime === 'image/webp' ? 'image/png' : mime, image: Buffer.from(file.image) })
      continue
    }
    let text, selection
    if (sheet) {
      selection = formatSelection(file.selection, extension === 'csv')
      if (selection.error) return selection
      text = selection.text
    } else if (preview) {
      return invalid
    } else if (printed) {
      text = file.printedText
    } else if (label) {
      text = file.extractedText
      if (typeof text !== 'string' || !text.startsWith(label)) return invalid
    } else {
      if (typeof data !== 'string' || data.length !== Math.ceil(size / 3) * 4) return invalid
      const buffer = Buffer.from(data, 'base64')
      if (buffer.length !== size || buffer.toString('base64') !== data) return invalid
      try {
        text = decoder.decode(buffer)
      } catch {
        return { error: 'Save the attached files as UTF-8 text and try again.' }
      }
    }
    for (const _ of text) {
      if (++characters > 100_000) {
        return { error: 'Choose fewer files or shorten the text to 100,000 characters or fewer.' }
      }
    }
    const content = label ? text.slice(label.length) : text
    if (!content.trim() || content.includes('\0') || !content.isWellFormed()) {
      return label || printed ? invalid : { error: 'Choose nonempty UTF-8 text files.' }
    }
    if (preview) return selection
    localFiles.push({ name, text })
  }
  for (const file of localFiles) {
    if (file.image && !validLocalImage(file, nativeImage)) {
      return { error: 'Could not verify the prepared image. Choose the image again or export a smaller copy.' }
    }
  }
  return { localFiles }
}

module.exports = { decodeLocalFiles, previewLocalSheet }
