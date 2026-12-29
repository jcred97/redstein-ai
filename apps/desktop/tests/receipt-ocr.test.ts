import { afterEach, expect, test, vi } from 'vitest'
import { readReceiptText } from '../src/finance/receipts/receiptOcr'

const createWorker = vi.hoisted(() => vi.fn())
vi.mock('tesseract.js', () => ({
  default: { createWorker, OEM: { LSTM_ONLY: 1 }, PSM: { SPARSE_TEXT: 11 } },
}))

const image = new Blob(['receipt'])
const size = { width: 640, height: 900 }

afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

test('cancel during initialization shuts down the late worker before it can read the image', async () => {
  const controller = new AbortController()
  const worker = { recognize: vi.fn(), terminate: vi.fn() }
  createWorker.mockImplementation(() => {
    controller.abort()
    return Promise.resolve(worker)
  })
  await expect(readReceiptText(image, size, controller.signal)).rejects.toMatchObject({ name: 'AbortError' })
  expect(worker.recognize).not.toHaveBeenCalled()
  expect(worker.terminate).toHaveBeenCalledOnce()
})

test('a stalled recognition times out and terminates its local worker', async () => {
  vi.useFakeTimers()
  let markStarted: () => void
  const started = new Promise<void>(resolve => { markStarted = resolve })
  const worker = {
    recognize: () => {
      markStarted()
      return new Promise(() => {})
    },
    terminate: vi.fn(),
  }
  createWorker.mockResolvedValue(worker)
  const result = readReceiptText(image, size, new AbortController().signal)
  await started
  vi.advanceTimersByTime(45_000)
  await expect(result).rejects.toThrow(/too long/)
  expect(worker.terminate).toHaveBeenCalledOnce()
})

test.each(['success', 'failure'])('receipt scanning keeps the first result on shop footer %s', async outcome => {
  const text = 'Merchandise subtotal 75.00\nOrder total 98.00'
  const lines = [{ text: 'View shop', bbox: { y0: 210, y1: 230 } }]
  const worker = {
    recognize: vi.fn().mockResolvedValueOnce({ data: { text, blocks: [{ paragraphs: [{ lines }] }] } }),
    setParameters: vi.fn(),
    terminate: vi.fn(),
  }
  const shopFooter = 'Little Shop'
  if (outcome === 'success') worker.recognize.mockResolvedValueOnce({ data: { text: shopFooter } })
  else worker.recognize.mockRejectedValueOnce(new Error('Unreadable footer'))
  createWorker.mockResolvedValue(worker)
  const result = await readReceiptText(image, size, new AbortController().signal)
  expect(result).toEqual(outcome === 'success' ? { text, shopFooter } : { text })
  expect(worker.recognize).toHaveBeenNthCalledWith(1, image, {}, { text: true, blocks: true })
  expect(worker.setParameters).toHaveBeenCalledExactlyOnceWith({ tessedit_pageseg_mode: 11 })
  expect(worker.recognize).toHaveBeenLastCalledWith(image, { rectangle: { left: 0, top: 190, width: 640, height: 710 } })
  expect(worker.terminate).toHaveBeenCalledOnce()
})
