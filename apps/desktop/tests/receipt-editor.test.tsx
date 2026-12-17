import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { readReceiptText } from '../src/finance/receipts/receiptOcr'
import { FinanceScreen } from '../src/screens/FinanceScreen'

vi.mock('../src/finance/receipts/receiptOcr', () => ({ readReceiptText: vi.fn() }))

const scan = vi.mocked(readReceiptText)
const receipt = new File(['sample'], 'lunch.png', { type: 'image/png' })
const text = [
  'Title: Lunch', 'Merchant: Pine Street Cafe', 'Date: 2026-12-12', 'Time: 7:05 PM',
  'Total Paid: PHP 224.00', 'Payment Method: BPI Debit Card', 'Reference: 987654',
].join('\n')
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const dialog = () => within(screen.getByRole('dialog'))
const history = () => screen.getByRole('region', { name: 'Expense history' })
const selectImage = () => fireEvent.change(dialog().getByLabelText('Receipt image file'), { target: { files: [receipt] } })
const revoke = vi.fn()

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-15T04:00:00Z'))
  vi.stubGlobal('Image', class {
    naturalWidth = 900
    naturalHeight = 1800
    decode() { return Promise.resolve() }
  })
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL() { return 'blob:receipt' }
    static revokeObjectURL = revoke
  })
  scan.mockResolvedValue({ text })
  render(<FinanceScreen />)
  click('Expense Groups')
  click('Personal')
  click('Expenses')
  click('+ New Expense')
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.resetAllMocks()
  vi.useRealTimers()
  sessionStorage.clear()
})

async function openConnectedScanner() {
  click('Cancel')
  const send = vi.fn<typeof window.scanOpenAIReceipt>()
  const cancel = vi.fn().mockResolvedValue(undefined)
  vi.stubGlobal('openAISettings', { status: async () => ({ suffix: 'test' }) })
  vi.stubGlobal('listReceiptModels', async () => ({ models: ['gpt-6-luna', 'gpt-6.3-astra'] }))
  vi.stubGlobal('scanOpenAIReceipt', send)
  vi.stubGlobal('cancelReceiptScan', cancel)
  const context = { fillRect: vi.fn(), drawImage: vi.fn() }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D)
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,/9j/')
  click('+ New Expense')
  const model = await dialog().findByLabelText('Receipt model')
  await waitFor(() => expect(model).toHaveValue('gpt-6-luna'))
  selectImage()
  await dialog().findByAltText('Receipt image preview')
  return { send, cancel, model }
}

test('OpenAI waits for explicit consent and sends only the chosen model and image', async () => {
  const { send, model } = await openConnectedScanner()
  fireEvent.change(model, { target: { value: 'gpt-6.3-astra' } })
  expect(send).not.toHaveBeenCalled()
  expect(scan).not.toHaveBeenCalled()
  send.mockResolvedValue({ suggestions: { title: 'Lunch', amount: '99.00' } })
  click('Scan with OpenAI')
  expect(dialog().getByText('Scanning with GPT-6.3 Astra…')).toBeVisible()
  expect(await dialog().findByText('Suggestions from GPT-6.3 Astra')).toBeVisible()
  fireEvent.click(await dialog().findByRole('button', { name: 'Use title' }))
  expect(send).toHaveBeenCalledExactlyOnceWith('gpt-6.3-astra', 'data:image/jpeg;base64,/9j/')
  expect(dialog().getByLabelText(/^Amount/)).toHaveValue('')
  click('Use amount')
  click('Save expense')
  expect(history()).toHaveTextContent('4 matching expenses · ₱836.25 total')
  expect(sessionStorage.getItem('finance.sampleExpenses.v2')).not.toContain('data:image')
})

test('scan results appear beside the scanner and keep the chosen model available', async () => {
  const { send, model } = await openConnectedScanner()
  fireEvent.change(model, { target: { value: 'gpt-6.3-astra' } })
  send.mockResolvedValue({ suggestions: { title: 'Lunch' } })
  click('Scan with OpenAI')

  const results = await dialog().findByRole('region', { name: 'Receipt suggestions' })
  const scanner = dialog().getByRole('region', { name: 'Receipt image' })
  expect(scanner.nextElementSibling).toBe(results)
  expect(within(results).getByRole('button', { name: 'Use title' })).toBeVisible()
  expect(within(scanner).getByRole('combobox', { name: 'Receipt model' })).toHaveValue('gpt-6.3-astra')
  expect(dialog().getByRole('button', { name: 'Scan with OpenAI' })).toBeEnabled()
  click('Use title')
  expect(dialog().getByLabelText('Title')).toHaveValue('Lunch')
  expect(send).toHaveBeenCalledOnce()
  expect(scan).not.toHaveBeenCalled()
})

test('a scan without suggestions keeps settings open for a retry', async () => {
  const { send } = await openConnectedScanner()
  send.mockResolvedValue({ suggestions: {} })
  click('Scan with OpenAI')
  expect(await dialog().findByText(/No clear expense details/)).toBeVisible()
  expect(dialog().queryByRole('region', { name: 'Receipt suggestions' })).toBeNull()
  expect(dialog().getByRole('button', { name: 'Scan with OpenAI' })).toBeEnabled()
})

test('switching to Tesseract reuses the preview and ignores a late OpenAI response', async () => {
  const { send, cancel } = await openConnectedScanner()
  let finish!: (result: { suggestions: { amount: string } }) => void
  send.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  click('Scan with OpenAI')
  fireEvent.change(dialog().getByLabelText('Scanning method'), { target: { value: 'local' } })
  expect(cancel).toHaveBeenCalledOnce()
  await dialog().findByRole('button', { name: 'Use amount' })
  await act(async () => { finish({ suggestions: { amount: '55.00' } }) })
  click('Use amount')
  expect(dialog().getByLabelText(/^Amount/)).toHaveValue('224.00')
  click('Cancel')
  expect(history()).toHaveTextContent('3 matching expenses · ₱737.25 total')
})

test('a scan leaves the draft untouched until reviewed and saves only the corrected expense', async () => {
  const title = dialog().getByLabelText('Title')
  fireEvent.change(title, { target: { value: 'Draft' } })
  selectImage()
  await dialog().findByRole('button', { name: 'Use amount' })
  expect(dialog().getByRole('region', { name: 'Receipt suggestions' })).toBeVisible()
  expect(title).toHaveValue('Draft')
  expect(dialog().getByLabelText(/^Amount/)).toHaveValue('')
  expect(sessionStorage.getItem('finance.sampleExpenses.v2')).toBeNull()
  for (const field of ['title', 'merchant', 'amount', 'date', 'time', 'payment method', 'bank']) click('Use ' + field)
  expect(title).toHaveValue('Lunch')
  expect(dialog().getByLabelText(/^Merchant/)).toHaveValue('Pine Street Cafe')
  expect(dialog().getByLabelText(/^Date/)).toHaveValue('2026-12-12')
  expect(dialog().getByLabelText(/^Time/)).toHaveValue('19:05')
  expect(dialog().getByLabelText('Payment Provider')).toHaveValue('BPI')
  const amount = dialog().getByLabelText(/^Amount/)
  expect(amount).toHaveValue('224.00')
  fireEvent.change(amount, { target: { value: '225.25' } })
  click('Save expense')
  expect(history()).toHaveTextContent('4 matching expenses · ₱962.50 total')
  expect(screen.getByRole('row', { name: /Lunch/ })).toHaveTextContent('₱225.25')
  expect(sessionStorage.getItem('finance.sampleExpenses.v2')).not.toMatch(/987654|blob:receipt|lunch\.png/)
  expect(revoke).toHaveBeenCalledWith('blob:receipt')
  click('Overview')
  expect(screen.getByRole('region', { name: 'Spent this month' })).toHaveTextContent('₱962.50')
})

test('pasting an image and canceling after applying suggestions preserves the original spending', async () => {
  fireEvent.paste(dialog().getByLabelText('Title'), { clipboardData: { items: [], files: [receipt] } })
  fireEvent.click(await dialog().findByRole('button', { name: 'Use amount' }))
  click('Cancel')
  expect(history()).toHaveTextContent('3 matching expenses · ₱737.25 total')
  expect(sessionStorage.getItem('finance.sampleExpenses.v2')).toBeNull()
  expect(revoke).toHaveBeenCalledWith('blob:receipt')
})

test('removing a receipt aborts its scan and ignores late results', async () => {
  let finish!: (result: { text: string }) => void
  scan.mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  selectImage()
  await waitFor(() => expect(scan).toHaveBeenCalledTimes(1))
  click('Remove image')
  expect(scan.mock.calls[0][2].aborted).toBe(true)
  await act(async () => { finish({ text }) })
  expect(dialog().queryByRole('button', { name: 'Use amount' })).toBeNull()
  expect(dialog().getByLabelText(/^Amount/)).toHaveValue('')
})

test('invalid files and failed scans allow retry without losing manual input', async () => {
  const title = dialog().getByLabelText('Title')
  fireEvent.change(title, { target: { value: 'Manual entry' } })
  const file = new File(['test'], 'receipt.pdf', { type: 'application/pdf' })
  fireEvent.change(dialog().getByLabelText('Receipt image file'), { target: { files: [file] } })
  expect(dialog().getByRole('alert')).toHaveTextContent('PNG, JPEG, or WebP')
  expect(scan).not.toHaveBeenCalled()
  scan.mockRejectedValueOnce(new Error('OCR failed'))
  selectImage()
  expect(await dialog().findByRole('alert')).toHaveTextContent('could not be read')
  selectImage()
  fireEvent.click(await dialog().findByRole('button', { name: 'Use amount' }))
  expect(title).toHaveValue('Manual entry')
  expect(dialog().queryByRole('alert')).toBeNull()
  expect(dialog().getByLabelText(/^Amount/)).toHaveValue('224.00')
})
