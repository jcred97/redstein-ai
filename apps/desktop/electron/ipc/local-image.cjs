const { crc32 } = require('node:zlib')

function pngSize(data) {
  if (data.toString('hex', 0, 8) !== '89504e470d0a1a0a') return
  let pixels = 0
  for (let offset = 8; offset + 12 <= data.length;) {
    const length = data.readUInt32BE(offset)
    const end = offset + 12 + length
    if (end > data.length || crc32(data.subarray(offset + 4, end - 4)) !== data.readUInt32BE(end - 4)) return
    const type = data.toString('latin1', offset + 4, offset + 8)
    if (offset === 8) {
      if (type !== 'IHDR' || length !== 13 || data[24] !== 8 ||
          ![2, 6].includes(data[25]) || data.readUIntBE(26, 3) !== 0) return
    } else if (type === 'IDAT') {
      pixels += length
    } else if (type === 'IEND' && !length && pixels && end === data.length) {
      return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) }
    } else return
    offset = end
  }
}

function jpegSize(data) {
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return
  let frame
  let quantization = false
  let huffman = false
  for (let offset = 2; offset + 4 <= data.length;) {
    const marker = data.readUInt16BE(offset)
    const length = data.readUInt16BE(offset + 2)
    const end = offset + 2 + length
    if (length < 2 || end > data.length) return
    if (marker === 0xffe0) {
      if (offset !== 2 || length !== 16 || data.toString('latin1', offset + 4, offset + 9) !== 'JFIF\0' ||
          data.readUInt16BE(end - 2) !== 0) return
    } else if (marker === 0xffe2) {
      if (length < 144 || data.toString('latin1', offset + 4, offset + 16) !== 'ICC_PROFILE\0' ||
          data.readUInt16BE(offset + 16) !== 0x0101 || data.readUInt32BE(offset + 18) !== length - 16 ||
          data.toString('latin1', offset + 54, offset + 58) !== 'acsp') return
    } else if (marker === 0xffdb) {
      if (length < 67) return
      quantization = true
    } else if (marker === 0xffc4) {
      if (length < 20) return
      huffman = true
    } else if (marker === 0xffc0) {
      if (frame || length !== 17 || data[offset + 4] !== 8 || data[offset + 9] !== 3) return
      frame = { width: data.readUInt16BE(offset + 7), height: data.readUInt16BE(offset + 5) }
    } else if (marker === 0xffda) {
      if (!frame || !quantization || !huffman || length !== 12 || data[offset + 4] !== 3 || end >= data.length - 2) return
      for (let i = data.indexOf(0xff, end); i >= 0; i = data.indexOf(0xff, i + 2)) {
        if (i === data.length - 2 && data[i + 1] === 0xd9) return frame
        if (data[i + 1] !== 0) return
      }
      return
    } else return
    offset = end
  }
}

function validLocalImage({ image, mime }, nativeImage) {
  try {
    const size = mime === 'image/jpeg' ? jpegSize(image) : pngSize(image)
    if (!size || !size.width || !size.height || size.width > 8192 || size.height > 8192 ||
        size.width * size.height > 16_000_000) return false
    const decoded = nativeImage.createFromBuffer(image)
    if (decoded.isEmpty()) return false
    const { width, height } = decoded.getSize()
    return width === size.width && height === size.height
  } catch {
    return false
  }
}

module.exports = { validLocalImage }
