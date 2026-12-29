type Dimensions = { width: number; height: number }

function invalid(): never {
  throw new Error('Could not read this image. Choose a valid PNG, JPEG or WebP file.')
}

function animated(): never {
  throw new Error('Animated images are not supported. Choose a still image.')
}

export function checkImageSize(width: number, height: number): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) invalid()
  if (width > 8192 || height > 8192 || width * height > 16_000_000) {
    throw new Error('Choose an image up to 8,192 pixels per side and 16 megapixels in total.')
  }
}

function dimensions(width: number, height: number): Dimensions {
  checkImageSize(width, height)
  return { width, height }
}

function tag(bytes: Uint8Array, offset: number) {
  return String.fromCharCode(...bytes.subarray(offset, offset + 4))
}

function png(bytes: Uint8Array, view: DataView) {
  if (bytes.length < 33 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
      view.getUint32(8) !== 13 || tag(bytes, 12) !== 'IHDR') invalid()
  const size = dimensions(view.getUint32(16), view.getUint32(20))
  const depths: Record<number, number[]> = { 0: [1, 2, 4, 8, 16], 2: [8, 16], 3: [1, 2, 4, 8], 4: [8, 16], 6: [8, 16] }
  if (!depths[bytes[25]]?.includes(bytes[24]) || bytes[26] || bytes[27] || bytes[28] > 1) invalid()
  let data = 0
  for (let offset = 33; offset + 12 <= bytes.length;) {
    const length = view.getUint32(offset)
    const type = tag(bytes, offset + 4)
    offset += length + 12
    if (offset > bytes.length || type === 'IHDR') invalid()
    if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') animated()
    if (type === 'IDAT') data += length
    if (type === 'IEND') {
      if (!data || length || offset !== bytes.length) invalid()
      return size
    }
  }
  return invalid()
}

function scanEnd(bytes: Uint8Array, start: number) {
  let offset = bytes.indexOf(0xff, start)
  while (offset >= 0) {
    const marker = bytes[offset + 1]
    if (marker !== 0 && !(marker >= 0xd0 && marker <= 0xd7)) break
    offset = bytes.indexOf(0xff, offset + 2)
  }
  if (offset <= start) invalid()
  return offset
}

function jpeg(bytes: Uint8Array, view: DataView) {
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) invalid()
  let frame: Dimensions | undefined
  let scanned = false
  let offset = 2
  while (offset < bytes.length) {
    if (bytes[offset++] !== 0xff) invalid()
    while (bytes[offset] === 0xff) offset++
    const marker = bytes[offset++]
    if (marker === 0xd9 && scanned && frame && offset === bytes.length) return frame
    if (offset + 2 > bytes.length) invalid()
    const length = view.getUint16(offset)
    if (length < 2 || offset + length > bytes.length) invalid()
    if (marker >= 0xc0 && marker <= 0xc2) {
      if (frame || length < 11 || bytes[offset + 2] !== 8 || length !== 8 + 3 * bytes[offset + 7]) invalid()
      frame = dimensions(view.getUint16(offset + 5), view.getUint16(offset + 3))
    } else if (marker === 0xda) {
      if (!frame || length < 8 || length !== 6 + 2 * bytes[offset + 2]) invalid()
      offset = scanEnd(bytes, offset + length)
      scanned = true
      continue
    } else if (marker !== 0xc4 && marker !== 0xdb && marker !== 0xdd && marker !== 0xfe &&
        !(marker >= 0xe0 && marker <= 0xef)) invalid()
    offset += length
  }
  return invalid()
}

function webp(bytes: Uint8Array, view: DataView) {
  if (bytes.length < 20 || tag(bytes, 0) !== 'RIFF' || view.getUint32(4, true) + 8 !== bytes.length ||
      tag(bytes, 8) !== 'WEBP') invalid()
  let canvas: Dimensions | undefined
  let frame: Dimensions | undefined
  for (let offset = 12; offset < bytes.length;) {
    if (offset + 8 > bytes.length) invalid()
    const type = tag(bytes, offset)
    const length = view.getUint32(offset + 4, true)
    const start = offset + 8
    offset = start + length + (length & 1)
    if (offset > bytes.length || ((length & 1) && bytes[offset - 1])) invalid()
    if (type === 'ANIM' || type === 'ANMF') animated()
    if (type === 'VP8X') {
      if (start !== 20 || length !== 10 || (view.getUint32(start, true) & 0xffffffc1)) invalid()
      if (bytes[start] & 2) animated()
      canvas = dimensions((view.getUint32(start + 4, true) & 0xffffff) + 1, (view.getUint32(start + 6, true) >>> 8) + 1)
    } else if (type === 'VP8L') {
      if (frame || length <= 5 || bytes[start] !== 0x2f) invalid()
      const bits = view.getUint32(start + 1, true)
      if (bits >>> 29) invalid()
      frame = dimensions((bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1)
    } else if (type === 'VP8 ') {
      if (frame || length <= 10 || (bytes[start] & 1) || bytes[start + 3] !== 0x9d ||
          view.getUint16(start + 4) !== 0x012a) invalid()
      frame = dimensions(view.getUint16(start + 6, true) & 0x3fff, view.getUint16(start + 8, true) & 0x3fff)
    } else if (!canvas) invalid()
  }
  if (!frame || (canvas && (frame.width !== canvas.width || frame.height !== canvas.height))) invalid()
  return frame
}

export function imageHeader(bytes: Uint8Array, mime: string): Dimensions {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (mime === 'image/png') return png(bytes, view)
  if (mime === 'image/jpeg') return jpeg(bytes, view)
  if (mime === 'image/webp') return webp(bytes, view)
  return invalid()
}
