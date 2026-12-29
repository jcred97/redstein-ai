import { expect, test } from 'vitest'
import { checkImageSize, imageHeader } from '../src/chat/attachments/images/imageHeader'

const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='),
  char => char.charCodeAt(0))

function replace(bytes: Uint8Array, offset: number, ...values: number[]) {
  const copy = bytes.slice()
  copy.set(values, offset)
  return copy
}

const frame = [0xff, 0xc0, 0, 11, 8, 0, 2, 0, 3, 1, 1, 0x11, 0]
const scan = [0xff, 0xda, 0, 8, 1, 1, 0, 0, 63, 0, 0x15, 0xff, 0, 0xff, 0xd1, 0x41]
const metadata = [0xff, 0xe1, 0, 6, 0xff, 0xc0, 0, 0]

function jpeg(...segments: number[][]) {
  return Uint8Array.of(0xff, 0xd8, ...segments.flat(), 0xff, 0xd9)
}

function tag(name: string) {
  return Array.from(name, char => char.charCodeAt(0))
}

function chunk(name: string, data: number[]) {
  return [...tag(name), data.length, 0, 0, 0, ...data, ...(data.length % 2 ? [0] : [])]
}

function webp(...chunks: number[][]) {
  const body = [...tag('WEBP'), ...chunks.flat()]
  return Uint8Array.of(...tag('RIFF'), body.length, 0, 0, 0, ...body)
}

const vp8 = chunk('VP8 ', [0x10, 0, 0, 0x9d, 1, 0x2a, 3, 0, 2, 0, 0x41])
const lossless = chunk('VP8L', [0x2f, 2, 0x40, 0, 0x10, 0x41])
const extended = chunk('VP8X', [0x10, 0, 0, 0, 2, 0, 0, 1, 0, 0])
const valid: [string, string, Uint8Array][] = [
  ['PNG', 'image/png', png],
  ['baseline JPEG with metadata', 'image/jpeg', jpeg(metadata, frame, scan)],
  ['progressive JPEG', 'image/jpeg', jpeg([0xff, 0xc2, ...frame.slice(2)], scan, scan)],
  ['lossy WebP', 'image/webp', webp(vp8)],
  ['lossless WebP', 'image/webp', webp(lossless)],
  ['extended WebP with transparency', 'image/webp', webp(extended, chunk('ALPH', [1]), vp8)],
  ['extended lossless WebP', 'image/webp', webp(extended, lossless)],
]

test.each(valid)('reads %s dimensions from the provided slice and rejects every truncation', (_, mime, bytes) => {
  const slice = Uint8Array.of(0, ...bytes, 0).subarray(1, bytes.length + 1)
  const size = mime === 'image/png' ? { width: 1, height: 1 } : { width: 3, height: 2 }
  expect(imageHeader(slice, mime)).toEqual(size)
  for (let end = 0; end < bytes.length; end++) {
    expect(() => imageHeader(bytes.subarray(0, end), mime)).toThrow(/valid PNG, JPEG or WebP/)
  }
  expect(() => imageHeader(bytes, mime === 'image/png' ? 'image/webp' : 'image/png')).toThrow(/valid PNG/)
})

test('rejects invalid PNG headers, chunk sizes, missing image data and unsupported formats', () => {
  for (const bytes of [
    replace(png, 0, 0), replace(png, 11, 12), replace(png, 24, 3), replace(png, 26, 1),
    replace(png, 33, 0xff), replace(png, 37, ...tag('tEXt')), Uint8Array.of(...png, 0),
  ]) expect(() => imageHeader(bytes, 'image/png')).toThrow(/valid PNG/)
  expect(() => imageHeader(png, 'image/gif')).toThrow(/valid PNG/)
})

test('rejects empty, duplicate or malformed JPEG frames and missing scans', () => {
  for (const bytes of [
    jpeg(frame), jpeg(scan), jpeg(frame, frame, scan), jpeg(frame, scan.slice(0, 10)),
    jpeg([0xff, 0xe1, 0, 1], frame, scan), jpeg([0xff, 0xe1, 0xff, 0xff], frame, scan),
    replace(jpeg(frame, scan), 11, 3), replace(jpeg(frame, scan), 7, 0, 0),
  ]) expect(() => imageHeader(bytes, 'image/jpeg')).toThrow(/valid PNG/)
})

test('checks WebP lengths, signatures, frame count and agreement with the extended canvas', () => {
  for (const bytes of [
    webp(extended), webp(extended, lossless, vp8), replace(webp(vp8), 23, 0),
    replace(webp(lossless), 20, 0), replace(webp(lossless), 24, 0x20),
    replace(webp(vp8), 16, 0xff), replace(webp(extended, vp8), 24, 7),
  ]) expect(() => imageHeader(bytes, 'image/webp')).toThrow(/valid PNG/)
})

test('rejects animation flags and chunks before decoding', () => {
  for (const name of ['acTL', 'fcTL', 'fdAT']) {
    expect(() => imageHeader(replace(png, 37, ...tag(name)), 'image/png')).toThrow(/still image/)
  }
  for (const bytes of [replace(webp(extended, vp8), 20, 2), webp(chunk('ANIM', [])), webp(extended, chunk('ANMF', []))]) {
    expect(() => imageHeader(bytes, 'image/webp')).toThrow(/still image/)
  }
})

test('rejects oversized encoded dimensions in every supported header', () => {
  expect(() => imageHeader(replace(png, 16, 0xff, 0xff, 0xff, 0xff), 'image/png')).toThrow(/8,192/)
  expect(() => imageHeader(replace(jpeg(frame, scan), 7, 0x10, 0, 0x10, 0), 'image/jpeg')).toThrow(/16 megapixels/)
  for (const bytes of [replace(webp(vp8), 26, 1, 0x20), replace(webp(lossless), 21, 0, 0x20),
    replace(webp(extended, vp8), 24, 0, 0x20)]) {
    expect(() => imageHeader(bytes, 'image/webp')).toThrow(/8,192/)
  }
})

test('enforces pixel and side limits independently on decoded dimensions', () => {
  checkImageSize(8192, 1)
  checkImageSize(1, 8192)
  checkImageSize(4000, 4000)
  for (const bad of [0, -1, 1.5, Infinity, NaN, 8193]) {
    expect(() => checkImageSize(bad, 1)).toThrow()
    expect(() => checkImageSize(1, bad)).toThrow()
  }
  expect(() => checkImageSize(4000, 4001)).toThrow(/16 megapixels/)
})
