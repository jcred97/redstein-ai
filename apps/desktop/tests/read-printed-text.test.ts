import { afterEach, expect, test, vi } from 'vitest'
import { readPrintedText } from '../src/chat/attachments/images/readPrintedText'

const createWorker = vi.hoisted(() => vi.fn())
vi.mock('tesseract.js', () => ({
  default: { createWorker, OEM: { LSTM_ONLY: 1 }, PSM: { SPARSE_TEXT: 11 } },
}))

function setup(width = 800, height = 600) {
  const image = new Blob(['prepared'], { type: 'image/png' })
  const file = { image, width, height, name: 'record.webp', mime: 'image/webp', size: 10 }
  const bitmap = { width, height, close: vi.fn() }
  const decode = vi.fn().mockResolvedValue(bitmap)
  vi.stubGlobal('createImageBitmap', decode)
  const context = { fillStyle: '', imageSmoothingQuality: '', fillRect: vi.fn(), drawImage: vi.fn() }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
  const png = new Blob(['scaled'], { type: 'image/png' })
  const encode = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(callback => callback(png))
  const recognize = vi.fn().mockResolvedValue({ data: { text: 'Delivery\nRef: Z-101\n' } })
  const terminate = vi.fn()
  createWorker.mockResolvedValue({ recognize, terminate })
  const controller = new AbortController()
  const read = () => readPrintedText(file, controller.signal)
  return { read, controller, bitmap, decode, context, encode, image, png, recognize, terminate }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  createWorker.mockReset()
})

test('reads a white-backed copy with the bundled English worker and preserves printed line breaks', async () => {
  const { read, bitmap, decode, context, encode, image, png, recognize, terminate } = setup()
  await expect(read()).resolves.toBe('Delivery\nRef: Z-101')
  expect(createWorker).toHaveBeenCalledExactlyOnceWith('eng', 1, expect.objectContaining({
    workerBlobURL: false, cacheMethod: 'none',
  }))
  const { workerPath, corePath, langPath } = createWorker.mock.calls[0][2]
  for (const path of [workerPath, corePath, langPath]) {
    expect(path).toBeTruthy()
    expect(new URL(path, document.baseURI).origin).toBe(location.origin)
  }
  expect(decode).toHaveBeenCalledExactlyOnceWith(image)
  expect(context.fillStyle).toBe('white')
  expect(context.fillRect).toHaveBeenCalledWith(0, 0, 1600, 1200)
  expect(context.fillRect).toHaveBeenCalledBefore(context.drawImage)
  expect(context.drawImage).toHaveBeenCalledWith(bitmap, 0, 0, 1600, 1200)
  expect(encode).toHaveBeenCalledWith(expect.any(Function), 'image/png')
  expect(encode.mock.contexts[0]).toMatchObject({ width: 0, height: 0 })
  expect(bitmap.close).toHaveBeenCalledOnce()
  expect(recognize).toHaveBeenCalledExactlyOnceWith(png, {}, { text: true })
  expect(terminate).toHaveBeenCalledOnce()
})

test.each([
  [3200, 3200, 4000, 4000], [1000, 5120, 1600, 8192], [8192, 32, 8192, 32],
])('caps a %i × %i image by both pixels and longest side', async (width, height, scaledWidth, scaledHeight) => {
  const { read, bitmap, context } = setup(width, height)
  await read()
  expect(context.drawImage).toHaveBeenCalledWith(bitmap, 0, 0, scaledWidth, scaledHeight)
})

test.each([[8193, 10], [4001, 4000], [0, 8]])('rejects unsafe dimensions %i × %i before decoding', async (width, height) => {
  const { read, decode } = setup(width, height)
  await expect(read()).rejects.toThrow()
  expect(decode).not.toHaveBeenCalled()
  expect(createWorker).not.toHaveBeenCalled()
})

test.each(['\n  ', '| — .'])('offers recovery for unreadable output %#', async text => {
  const { read, recognize, terminate } = setup()
  recognize.mockResolvedValue({ data: { text } })
  await expect(read()).rejects.toThrow(/No readable printed text.*clearer image/)
  expect(terminate).toHaveBeenCalledOnce()
})

test('failed conversion and changed dimensions release resources without submitting the preview', async () => {
  const { read, bitmap, encode, recognize, terminate } = setup()
  encode.mockImplementationOnce(callback => callback(null))
  await expect(read()).rejects.toThrow(/Could not read/)
  bitmap.width++
  await expect(read()).rejects.toThrow(/Could not read/)
  expect(encode).toHaveBeenCalledOnce()
  expect(recognize).not.toHaveBeenCalled()
  expect(bitmap.close).toHaveBeenCalledTimes(2)
  expect(terminate).toHaveBeenCalledTimes(2)
})

test('cancelling conversion discards late pixels and terminates the reader', async () => {
  const { read, bitmap, controller, encode, png, recognize, terminate } = setup()
  encode.mockImplementationOnce(callback => {
    controller.abort()
    callback(png)
  })
  await expect(read()).rejects.toMatchObject({ name: 'AbortError' })
  expect(recognize).not.toHaveBeenCalled()
  expect(bitmap.close).toHaveBeenCalledOnce()
  expect(terminate).toHaveBeenCalledOnce()
})

test('cancelling a stalled recognition does not wait for the worker to respond', async () => {
  const { read, controller, recognize, terminate } = setup()
  recognize.mockImplementationOnce(() => {
    controller.abort()
    return new Promise(() => {})
  })
  await expect(read()).rejects.toMatchObject({ name: 'AbortError' })
  expect(terminate).toHaveBeenCalledOnce()
})

test('worker errors give local recovery guidance without exposing internal details', async () => {
  const { read, recognize, terminate } = setup()
  recognize.mockRejectedValueOnce(new Error('private image content'))
  await expect(read()).rejects.toThrow(/^Could not read this image\. Crop around the printed text and try again\.$/)
  expect(terminate).toHaveBeenCalledOnce()
})
