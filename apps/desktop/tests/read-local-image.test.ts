import { afterEach, expect, test, vi } from 'vitest'
import { readLocalImage } from '../src/chat/attachments/images/readLocalImage'

const png = 'iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAABHNCSVQICAgIfAhkiAAAAAFzUkdCAK7OHOkAAAARSURBVAiZYzBOm/mfgYGBAQAM/AIyl/Oz9gAAAABJRU5ErkJggg=='
const webp = 'UklGRloAAABXRUJQVlA4WAoAAAAQAAAAAQAAAAAAQUxQSAMAAAAA/wAAVlA4IDAAAAAQAgCdASoCAAEAAIAOJaACdLoB+AH4AAPIAP74I2//bQxT4g/ZN/+vRB4g36mgAAA='
const rotatedJpeg = '/9j/4QAiRXhpZgAASUkqAAgAAAABABIBAwABAAAABgAAAAAAAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgK' +
  'CgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQ' +
  'EBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAABAAIDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAA' +
  'AAn/xAAbEAEAAAcAAAAAAAAAAAAAAAAAAgQGBzZ1s//EABQBAQAAAAAAAAAAAAAAAAAAAAP/xAAbEQAABwEAAAAAAAAAAAAA' +
  'AAAAAQIDM3GxBP/aAAwDAQACEQMRAD8AmTcHPak2852jAN0TLs9BMRJosH//2Q=='

function file(source = png, name = 'chart.png') {
  return new File([Uint8Array.from(atob(source), char => char.charCodeAt(0))], name, { type: 'application/octet-stream' })
}

function setup(width = 2, height = 1) {
  const bitmap = { width, height, close: vi.fn() }
  const decode = vi.fn().mockResolvedValue(bitmap)
  vi.stubGlobal('createImageBitmap', decode)
  const drawImage = vi.fn()
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
    .mockReturnValue({ drawImage } as unknown as CanvasRenderingContext2D)
  const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob')
    .mockImplementation((callback, type) => callback(new Blob(['converted'], { type })))
  return { bitmap, decode, drawImage, context, encode }
}

afterEach(() => { vi.restoreAllMocks() })

test.each([
  [png, 'shot.png', 'image/png', 'image/png', 2, 1],
  [webp, 'shape.webp', 'image/webp', 'image/png', 2, 1],
  [rotatedJpeg, 'photo.jpg', 'image/jpeg', 'image/jpeg', 1, 2],
] as const)('normalizes image %# with oriented dimensions and original file details',
  async (source, name, mime, type, width, height) => {
    const { bitmap, decode, drawImage, context, encode } = setup(width, height)
    const input = file(source, name)
    const result = await readLocalImage(input, mime)
    expect(decode).toHaveBeenCalledExactlyOnceWith(expect.any(Blob), { imageOrientation: 'from-image' })
    const decoded = decode.mock.calls[0][0]
    expect(decoded).not.toBeInstanceOf(File)
    expect(decoded).toMatchObject({ type: mime, size: input.size })
    expect(context).toHaveBeenCalledWith('2d', { alpha: true })
    expect(drawImage).toHaveBeenCalledExactlyOnceWith(bitmap, 0, 0)
    expect(bitmap.close).toHaveBeenCalledOnce()
    if (type === 'image/jpeg') expect(encode).toHaveBeenCalledWith(expect.any(Function), type, 0.95)
    else expect(encode).toHaveBeenCalledWith(expect.any(Function), type)
    expect(encode.mock.contexts[0]).toMatchObject({ width: 0, height: 0 })
    expect(result).toEqual({ name, mime, size: input.size, width, height, image: expect.any(Blob) })
    expect(result.image).toMatchObject({ size: 9, type })
  })

test('malformed and mislabeled images stop before decoding', async () => {
  const { decode } = setup()
  await expect(readLocalImage(new File(['broken'], 'bad.png'), 'image/png')).rejects.toThrow()
  await expect(readLocalImage(file(webp), 'image/png')).rejects.toThrow()
  expect(decode).not.toHaveBeenCalled()
})

test.each([[3, 1], [8193, 1], [4001, 4000]])('rejects unexpected or unsafe decoded dimensions %i × %i', async (width, height) => {
  const { context, bitmap, encode } = setup(width, height)
  await expect(readLocalImage(file(), 'image/png')).rejects.toThrow(/dimensions|pixels/)
  expect(bitmap.close).toHaveBeenCalledOnce()
  expect(context).not.toHaveBeenCalled()
  expect(encode).not.toHaveBeenCalled()
})

test('rejects a failed decode, unavailable canvas or invalid output without returning the original file', async () => {
  const { decode, bitmap, context, encode } = setup()
  decode.mockRejectedValueOnce(new Error('decoder failure'))
  await expect(readLocalImage(file(), 'image/png')).rejects.toThrow(/decode/)
  context.mockReturnValueOnce(null)
  await expect(readLocalImage(file(), 'image/png')).rejects.toThrow(/prepare/)
  for (const output of [null, new Blob([], { type: 'image/png' }), new Blob(['wrong'], { type: 'image/jpeg' })]) {
    encode.mockImplementationOnce(callback => callback(output))
    await expect(readLocalImage(file(), 'image/png')).rejects.toThrow(/prepare/)
  }
  expect(bitmap.close).toHaveBeenCalledTimes(4)
})

test('enforces the 10 MiB limit on the converted image as well as the source', async () => {
  const { encode, decode } = setup()
  const limit = 10 * 1024 * 1024
  const input = file()
  Object.defineProperty(input, 'size', { value: limit + 1 })
  await expect(readLocalImage(input, 'image/png')).rejects.toThrow(/10 MiB/)
  expect(decode).not.toHaveBeenCalled()
  for (const size of [limit, limit + 1]) {
    const output = new Blob(['out'], { type: 'image/png' })
    Object.defineProperty(output, 'size', { value: size })
    encode.mockImplementationOnce(callback => callback(output))
    const result = readLocalImage(file(webp, 'shape.webp'), 'image/webp')
    if (size === limit) expect((await result).image).toBe(output)
    else await expect(result).rejects.toThrow(/10 MiB/)
  }
})

test.each(['before', 'reading', 'decoding', 'encoding'])('cancelling %s prevents a late draft', async stage => {
  const { decode, bitmap, encode } = setup()
  const controller = new AbortController()
  if (stage === 'before') controller.abort()
  if (stage === 'decoding') decode.mockImplementationOnce(async () => {
    controller.abort()
    return bitmap
  })
  if (stage === 'encoding') encode.mockImplementationOnce(callback => {
    controller.abort()
    callback(new Blob(['late'], { type: 'image/png' }))
  })
  const result = readLocalImage(file(), 'image/png', controller.signal)
  if (stage === 'reading') controller.abort()
  await expect(result).rejects.toMatchObject({ name: 'AbortError' })
  expect(bitmap.close).toHaveBeenCalledTimes(stage === 'decoding' || stage === 'encoding' ? 1 : 0)
  expect(encode).toHaveBeenCalledTimes(stage === 'encoding' ? 1 : 0)
})
