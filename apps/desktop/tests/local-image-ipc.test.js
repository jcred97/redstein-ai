import { crc32 } from 'node:zlib'
import { expect, test, vi } from 'vitest'
import { decodeLocalFiles, previewLocalSheet } from '../electron/ipc/local-attachments.cjs'
import { encodeChatGPTImages } from '../electron/ipc/chatgpt-images.cjs'
import { png } from './image-fixture.js'

const jpeg = Buffer.from(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAA' +
  'AABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAA' +
  'ABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAA' +
  'AAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAA' +
  'AAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAA' +
  'AABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAMCAgIC' +
  'AgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgE' +
  'BAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAABAAIDASIAAhEB' +
  'AxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAn/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAAAP/E' +
  'ABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AJVAA//Z', 'base64')
const chart = png(false, 2)
const picture = { name: 'chart.PNG', mime: 'image/png', size: 160, image: new Uint8Array(chart) }
const photo = { name: 'photo.Jpg', mime: 'image/jpeg', size: 930, image: new Uint8Array(jpeg) }
const note = { name: 'code.txt', mime: 'text/plain', size: 2, data: 'SGk=' }
const printed = { name: 'card.WebP', mime: 'image/webp', size: 385, printedText: '  Order 42\nItem 1   ' }

function decoded(width, height) {
  return { isEmpty: () => false, getSize: () => ({ width, height }) }
}

function pngDimensions(width, height) {
  const data = Buffer.from(chart)
  data.writeUInt32BE(width, 16)
  data.writeUInt32BE(height, 20)
  data.writeUInt32BE(crc32(data.subarray(12, 29)), 29)
  return data
}

test('direct ChatGPT checks the prepared JPEG and PNG sizes and encodes only the submitted byte views', () => {
  const createFromBuffer = vi.fn(() => decoded(2, 2)).mockReturnValueOnce(decoded(2, 1))
  const image = Uint8Array.of(1, ...jpeg, 2).subarray(1, jpeg.length + 1)
  const files = [{ ...photo, image, size: image.length }, { ...picture, size: chart.length }]
  expect(encodeChatGPTImages(files, { createFromBuffer })).toEqual([
    { name: photo.name, mime: photo.mime, data: jpeg.toString('base64') },
    { name: picture.name, mime: picture.mime, data: chart.toString('base64') },
  ])
  expect(encodeChatGPTImages([photo, picture], { createFromBuffer })).toBeNull()
  expect(createFromBuffer).toHaveBeenCalledTimes(2)
})

test('local image bytes are copied from the exact view in selection order alongside text', () => {
  const createFromBuffer = vi.fn(() => decoded(2, 2)).mockReturnValueOnce(decoded(2, 1))
  const image = Uint8Array.of(12, ...chart, 34).subarray(1, chart.length + 1)
  const webp = { name: 'Chart.WebP', mime: 'image/webp', size: 80, image }
  const { localFiles } = decodeLocalFiles([photo, note, webp, picture], { createFromBuffer })
  image.fill(0)
  expect(localFiles).toEqual([
    { name: photo.name, mime: 'image/jpeg', image: jpeg }, { name: note.name, text: 'Hi' },
    { name: webp.name, mime: 'image/png', image: chart }, { name: picture.name, mime: 'image/png', image: chart },
  ])
  expect(createFromBuffer).toHaveBeenCalledTimes(3)
  for (const [bytes] of createFromBuffer.mock.calls) expect(Buffer.isBuffer(bytes)).toBe(true)
  expect(previewLocalSheet(picture)).toHaveProperty('error')
})

test('approved printed text retains corrections and spacing and only actual images are decoded', () => {
  const createFromBuffer = vi.fn(() => decoded(2, 2))
  const invoice = { ...printed, name: 'bill.PNG', mime: 'image/png', printedText: 'Cost: 25.00' }
  const label = { ...printed, name: 'label.jpeg', mime: 'image/jpeg', printedText: 'Batch B' }
  const { localFiles } = decodeLocalFiles([printed, picture, invoice, label], { createFromBuffer })
  expect(localFiles).toEqual([
    { name: printed.name, text: printed.printedText },
    { name: picture.name, mime: 'image/png', image: chart },
    { name: invoice.name, text: invoice.printedText },
    { name: label.name, text: label.printedText },
  ])
  expect(createFromBuffer).toHaveBeenCalledExactlyOnceWith(chart)
  expect(previewLocalSheet(printed)).toHaveProperty('error')
})

test('printed text requires original image metadata and rejects extra data or invalid text', () => {
  const createFromBuffer = vi.fn()
  const invalid = [
    { ...printed, name: 'card.pdf', mime: 'application/pdf' }, { ...printed, name: 'card.jpg' },
    { ...printed, name: '../card.webp' }, { ...printed, size: 0 }, { ...printed, image: picture.image },
    { ...printed, data: note.data }, { ...printed, extractedText: 'original' }, { ...printed, path: 'card.webp' },
    ...[undefined, null, 10, picture.image, ['ok'], '', ' \n\t', 'word\0word', '\ud800']
      .map(printedText => ({ ...printed, printedText })),
  ]
  for (const file of invalid) expect(decodeLocalFiles([file], { createFromBuffer })).toHaveProperty('error')
  expect(createFromBuffer).not.toHaveBeenCalled()
})

test('printed text shares source bytes, prepared UTF-8 bytes and Unicode character limits with other files', () => {
  const limit = 10 * 1024 * 1024
  const full = { ...printed, size: limit - note.size, printedText: '🌏'.repeat(99_998) }
  expect(decodeLocalFiles([full, note])).toHaveProperty('localFiles')
  expect(decodeLocalFiles([note, { ...full, size: full.size + 1 }]).error).toContain('10 MiB')
  expect(decodeLocalFiles([note, { ...full, printedText: full.printedText + 'a' }]).error).toContain('100,000')
  const pdf = { name: 'doc.pdf', mime: 'application/pdf', size: limit - 4, extractedText: '[PDF page 1]\nHi' }
  const short = { ...printed, size: 1, printedText: '🌏' }
  expect(decodeLocalFiles([pdf, short])).toHaveProperty('localFiles')
  expect(decodeLocalFiles([short, { ...pdf, size: pdf.size + 1 }]).error).toContain('10 MiB')
})

test('rejects paths, URLs, extra properties, non-byte views and unconverted WebP before native decode', () => {
  const createFromBuffer = vi.fn()
  const invalid = [
    { ...picture, name: '../chart.png' }, { ...picture, name: 'https://example.org/chart.png' },
    { ...picture, name: 'chart.jpg' }, { ...picture, name: 'chart.gif', mime: 'image/gif' },
    { ...picture, name: 'chart.png\n' }, { ...picture, path: 'chart.png' }, { ...picture, url: 'https://example.org' },
    { ...picture, size: 0 }, { ...picture, size: 2.5 }, { ...picture, data: 'other' },
    { ...picture, image: jpeg }, { ...photo, image: chart },
    { ...picture, name: 'raw.webp', mime: 'image/webp', image: Buffer.from('RIFF____WEBP') },
    ...[null, 'https://example.org', 'data:image/png;base64,aA==', 'C:\\x.png', [], [...chart], new Uint8Array(),
      new Uint16Array(chart), new Uint8ClampedArray(chart), new DataView(chart.buffer),
      new Uint8Array(new SharedArrayBuffer(3)), chart.buffer].map(image => ({ ...picture, image })),
  ]
  for (const file of invalid) expect(decodeLocalFiles([file], { createFromBuffer })).toHaveProperty('error')
  expect(createFromBuffer).not.toHaveBeenCalled()
})

test('source and prepared totals, file count and text limits are enforced independently before decoding', () => {
  const createFromBuffer = vi.fn(() => decoded(2, 2))
  const limit = 10 * 1024 * 1024
  const small = { ...picture, size: chart.length - 1 }
  const pdf = { name: 'doc.pdf', mime: 'application/pdf', size: limit - chart.length, extractedText: '[PDF page 1]\nHello' }
  const check = files => decodeLocalFiles(files, { createFromBuffer })
  expect(check([small, { ...pdf, size: pdf.size + 1 }]).error).toContain('10 MiB')
  expect(check([pdf, { ...small, size: chart.length + 1 }]).error).toContain('10 MiB')
  expect(check([small, { ...pdf, extractedText: pdf.extractedText + 'a'.repeat(100_000) }]).error).toContain('100,000')
  expect(check([small, note, small, note, small]).error).toContain('4 files')
  expect(createFromBuffer).not.toHaveBeenCalled()
  expect(check([small, pdf])).toHaveProperty('localFiles')
  expect(createFromBuffer).toHaveBeenCalledOnce()
})

test('rejects corrupt, animated, metadata-bearing or oversized PNGs before native decode', () => {
  const createFromBuffer = vi.fn()
  const corrupt = Buffer.from(chart)
  corrupt[45] ^= 1
  const animation = Buffer.from('000000086163544c000000010000000000000000', 'hex')
  animation.writeUInt32BE(crc32(animation.subarray(4, 16)), 16)
  for (const image of [
    corrupt, png(true, 2), chart.subarray(0, -1), Buffer.concat([chart, chart]),
    Buffer.concat([chart.subarray(0, 33), animation, chart.subarray(33)]),
    pngDimensions(0, 1), pngDimensions(8193, 1), pngDimensions(4000, 4001),
  ]) expect(decodeLocalFiles([{ ...picture, image }], { createFromBuffer })).toHaveProperty('error')
  expect(createFromBuffer).not.toHaveBeenCalled()
})

test('rejects truncated, multi-frame, EXIF-bearing and oversized JPEGs before native decode', () => {
  const createFromBuffer = vi.fn()
  const frame = jpeg.indexOf(Buffer.from([0xff, 0xc0]))
  const large = Buffer.from(jpeg)
  large.writeUInt16BE(8193, frame + 7)
  const exif = Buffer.from('ffe10008457869660000', 'hex')
  for (const image of [
    jpeg.subarray(0, -1), large, Buffer.concat([jpeg, jpeg]),
    Buffer.concat([jpeg.subarray(0, frame), exif, jpeg.subarray(frame)]),
    Buffer.concat([jpeg.subarray(0, frame + 19), jpeg.subarray(frame)]),
  ]) expect(decodeLocalFiles([{ ...photo, image }], { createFromBuffer })).toHaveProperty('error')
  expect(createFromBuffer).not.toHaveBeenCalled()
})

test('requires a successful native decode with matching dimensions and hides native errors', () => {
  const createFromBuffer = vi.fn().mockImplementationOnce(() => { throw new Error('private') })
    .mockReturnValueOnce({ isEmpty: () => true }).mockReturnValueOnce(decoded(2, 3))
  for (let i = 0; i < 3; i++) {
    const result = decodeLocalFiles([picture], { createFromBuffer })
    expect(result).toEqual({ error: expect.stringMatching(/verify/) })
    expect(result.error).not.toContain('private')
  }
  expect(createFromBuffer).toHaveBeenCalledTimes(3)
  expect(decodeLocalFiles([photo])).toHaveProperty('error')
})
