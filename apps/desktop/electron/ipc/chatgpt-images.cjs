const { decodeLocalFiles } = require('./local-attachments.cjs')

function validChatGPTImages(files, prepared = false) {
  if (!Array.isArray(files) || !files.length || files.length > 4) return false
  const fields = prepared ? ['name', 'mime', 'size', 'image'] : ['name', 'mime', 'size']
  let total = 0
  for (const file of files) {
    if (!file || typeof file !== 'object' || Array.isArray(file) ||
        Object.keys(file).length !== fields.length || !fields.every(key => Object.hasOwn(file, key))) return false
    const { name, mime, size } = file
    if (typeof name !== 'string' || name.length > 510 || Array.from(name).length > 255 ||
        /[\\/:"*?<>|\p{C}]|[^\S ]/u.test(name)) return false
    const extension = /\.(png|jpe?g)$/i.exec(name)
    if (!extension || !name.slice(0, extension.index).trim() ||
        mime !== (extension[1].toLowerCase() === 'png' ? 'image/png' : 'image/jpeg')) return false
    if (!Number.isSafeInteger(size) || size < 1 || (prepared && file.image?.byteLength !== size)) return false
    total += size
    if (total > 10 * 1024 * 1024) return false
  }
  return true
}

function encodeChatGPTImages(files, nativeImage) {
  if (!validChatGPTImages(files, true)) return null
  const { localFiles } = decodeLocalFiles(files, nativeImage)
  if (!localFiles) return null
  return localFiles.map(({ name, mime, image }) => ({ name, mime, data: image.toString('base64') }))
}

module.exports = { validChatGPTImages, encodeChatGPTImages }
