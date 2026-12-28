const textTypes = new Map([
  ['txt', 'text/plain'], ['md', 'text/markdown'], ['csv', 'text/csv'], ['json', 'application/json'],
])

function decodeLocalFiles(files) {
  if (!Array.isArray(files) || !files.length || files.length > 4) {
    return { error: 'Choose up to 4 text files for this local message.' }
  }
  const invalid = { error: 'Check the attached files and choose them again.' }
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const localFiles = []
  let bytes = 0
  let characters = 0
  for (const file of files) {
    if (!file || typeof file !== 'object' || Array.isArray(file) || Object.keys(file).length !== 4) return invalid
    const { name, mime, size, data } = file
    if (typeof name !== 'string' || !/^[^\\/:\x00-\x1f\x7f-\x9f\u2028\u2029]{1,255}$/u.test(name)) return invalid
    const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
    if (!name.includes('.') || typeof mime !== 'string' || textTypes.get(extension) !== mime) {
      return { error: 'Choose TXT, MD, CSV or JSON files for local chat.' }
    }
    if (!Number.isSafeInteger(size) || size < 1 || typeof data !== 'string') return invalid
    bytes += size
    if (bytes > 10 * 1024 * 1024) return { error: 'Attachments must total 10 MiB or less.' }
    if (data.length !== Math.ceil(size / 3) * 4) return invalid
    const buffer = Buffer.from(data, 'base64')
    if (buffer.length !== size || buffer.toString('base64') !== data) return invalid
    let text
    try {
      text = decoder.decode(buffer)
    } catch {
      return { error: 'Save the attached files as UTF-8 text and try again.' }
    }
    if (!text.trim() || text.includes('\0')) return { error: 'Choose nonempty UTF-8 text files.' }
    for (const _ of text) {
      if (++characters > 100_000) return { error: 'Text files must total 100,000 characters or fewer.' }
    }
    localFiles.push({ name, text })
  }
  return { localFiles }
}

module.exports = { decodeLocalFiles }
