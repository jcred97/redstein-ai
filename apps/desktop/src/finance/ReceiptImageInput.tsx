import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { modelName } from '../components/chat/ModelPicker'
import { amount, date, parseAmount } from './format'
import { suggestReceiptFields, type ReceiptSuggestions } from './receiptFields'
import { readReceiptText } from './receiptOcr'
import type { SampleExpense } from './sampleData'
import { bankMethods } from './sampleProviders'
import { ReceiptScannerControls } from './ReceiptScannerControls'
import './ReceiptImageInput.css'

declare global {
  interface Window {
    listReceiptModels(refresh?: boolean): Promise<{ models: string[] } | { error: string }>
    scanOpenAIReceipt(model: string, image: string): Promise<{ suggestions: ReceiptSuggestions } | { error: string }>
    cancelReceiptScan(): Promise<void>
  }
}

type Receipt = { image: HTMLImageElement; file: Blob }

const formats = ['image/png', 'image/jpeg', 'image/webp']
const aliases = new Map([
  ['bankofthephilippineislands', 'bpi'], ['bdounibank', 'bdo'], ['cimb', 'cimbbankphilippines'],
  ['gotyme', 'gotymebank'], ['maribank', 'maribankphilippines'], ['unionbankofthephilippines', 'unionbank'],
])

function bankKey(value: string) {
  const key = value.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
  return aliases.get(key) ?? key
}

const fields = [
  ['title', 'title'], ['merchant', 'merchant'], ['amount', 'amount'], ['date', 'date'],
  ['time', 'time'], ['paymentMethod', 'payment method'], ['bank', 'bank'],
] as const

type Props = {
  paymentMethod: SampleExpense['paymentMethod']
  providersFor: (method: string) => string[]
  onApply: (field: keyof ReceiptSuggestions, value: string) => void
}

async function clipboardImage() {
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = formats.find(format => item.types.includes(format))
      if (type) return await item.getType(type)
    }
  } catch {
    throw new Error('Clipboard access is unavailable. Press Ctrl+V or choose a saved image.')
  }
  throw new Error('Copy a PNG, JPEG, or WebP image first.')
}

function drawReceipt(image: HTMLImageElement, scale: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Image conversion is unavailable.')
  context.fillStyle = 'white'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.imageSmoothingQuality = 'high'
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}

async function prepareImage({ image, file }: Receipt) {
  const { naturalWidth: width, naturalHeight: height } = image
  const scale = Math.max(1, Math.min(2, 1800 / Math.max(width, height)))
  if (scale === 1 && file.type !== 'image/webp') return { file, width, height }
  const canvas = drawReceipt(image, scale)
  const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!png) throw new Error('This image could not be converted. Try a different one.')
  return { file: png, width: canvas.width, height: canvas.height }
}

function display(field: keyof ReceiptSuggestions, value: string) {
  if (field === 'date') return date(value)
  if (field === 'amount') {
    const cents = parseAmount(value)
    if (typeof cents === 'number') return amount(cents)
  }
  return value
}

export function ReceiptImageInput({ paymentMethod, providersFor, onApply }: Props) {
  const id = useId()
  const picker = useRef<HTMLInputElement>(null)
  const operation = useRef<AbortController | null>(null)
  const [method, setMethod] = useState<'loading' | 'local' | 'openai'>('loading')
  const [receipt, setReceipt] = useState<Receipt>()
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  const preview = receipt?.image.src
  const [expanded, setExpanded] = useState(false)
  const [suggestions, setSuggestions] = useState<ReceiptSuggestions>()
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')

  const stopScan = useCallback(() => {
    request.current?.abort()
    request.current = null
  }, [])

  const reset = useCallback(() => {
    operation.current?.abort()
    operation.current = null
    stopScan()
    setBusy(false)
    setReceipt(undefined)
    setExpanded(false)
    setSuggestions(undefined)
    setStatus('')
    setError('')
  }, [stopScan])

  const choose = useCallback(async (imageFile?: Blob) => {
    reset()
    const controller = new AbortController()
    operation.current = controller
    const { signal } = controller
    setStatus(imageFile ? 'Opening image…' : 'Waiting for clipboard…')
    try {
      const file = imageFile ?? await clipboardImage()
      if (signal.aborted) return
      if (!formats.includes(file.type) || !file.size) throw new Error('Choose a PNG, JPEG, or WebP image.')
      if (file.size > 8 * 1024 * 1024) throw new Error('Choose an image up to 8 MB.')
      setStatus('Opening image…')
      const url = URL.createObjectURL(file)
      signal.addEventListener('abort', () => URL.revokeObjectURL(url), { once: true })
      const image = new Image()
      image.src = url
      await image.decode().catch(() => { throw new Error('This image could not be opened. Try another image.') })
      if (signal.aborted) return
      if (!image.naturalWidth || !image.naturalHeight || image.naturalWidth * image.naturalHeight > 16_000_000) {
        throw new Error('Choose an image up to 16 megapixels, or crop it to the receipt.')
      }
      setStatus('')
      setReceipt({ image, file })
    } catch (reason) {
      if (signal.aborted) return
      reset()
      setError(reason instanceof Error ? reason.message : 'The image could not be opened.')
    }
  }, [reset])

  function showSuggestions(result: ReceiptSuggestions, source: string) {
    const hasResults = fields.some(([field]) => result[field])
    setSuggestions(hasResults ? result : undefined)
    setStatus(hasResults ? source :
      'No clear expense details were found. Enter them manually or try another image.')
  }

  useEffect(() => {
    if (!receipt) return
    setSuggestions(undefined)
    setError('')
    setStatus('')
    setBusy(false)
    if (method !== 'local') return stopScan

    const controller = new AbortController()
    const { signal } = controller
    async function recognize(input: Receipt) {
      setStatus('Reading receipt…')
      try {
        const { file, width, height } = await prepareImage(input)
        if (signal.aborted) return
        const { text, shopFooter } = await readReceiptText(file, { width, height }, signal)
        if (!signal.aborted) showSuggestions(suggestReceiptFields(text, shopFooter), 'On-device suggestions')
      } catch {
        if (signal.aborted) return
        setStatus('')
        setError('The receipt could not be read. Enter the details manually or try another image.')
      }
    }
    void recognize(receipt)
    return () => controller.abort()
  }, [receipt, method, stopScan])

  async function scanOpenAI(model: string) {
    if (method !== 'openai' || !receipt || request.current) return false
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    setBusy(true)
    setError('')
    setStatus('Scanning with ' + modelName(model) + '…')
    setSuggestions(undefined)
    try {
      const { image } = receipt
      const scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight))
      const data = drawReceipt(image, scale).toDataURL('image/jpeg', 0.94)
      signal.addEventListener('abort', () => { void window.cancelReceiptScan().catch(() => {}) }, { once: true })
      const result = await window.scanOpenAIReceipt(model, data)
      if (signal.aborted) return false
      if ('error' in result) {
        setError(result.error)
        setStatus('')
        return false
      }
      showSuggestions(result.suggestions, 'Suggestions from ' + modelName(model))
      return true
    } catch {
      if (!signal.aborted) {
        setError('Unable to scan with OpenAI. Try again or choose Local OCR.')
        setStatus('')
      }
      return false
    } finally {
      if (request.current === controller) request.current = null
      if (!signal.aborted) setBusy(false)
    }
  }

  useEffect(() => {
    const dialog = picker.current?.closest('dialog')
    function paste(event: ClipboardEvent) {
      const data = event.clipboardData
      if (!dialog?.open || !data) return
      const file = Array.from(data.files ?? []).find(file => formats.includes(file.type)) ??
        Array.from(data.items ?? []).find(item => item.kind === 'file' && formats.includes(item.type))?.getAsFile()
      if (!file) return
      event.preventDefault()
      void choose(file)
    }
    dialog?.addEventListener('paste', paste)
    return () => {
      dialog?.removeEventListener('paste', paste)
      operation.current?.abort()
    }
  }, [choose])

  const key = suggestions?.bank && bankKey(suggestions.bank)
  const bank = key && bankMethods.flatMap(providersFor).find(name => bankKey(name) === key)
  const bankHelp = !bank ? 'Unavailable in this expense group.' :
    !bankMethods.includes(paymentMethod) || !providersFor(paymentMethod).includes(bank)
      ? 'Select a compatible payment method first.' : ''

  return (
    <>
      <section className="receipt-input" aria-labelledby={id}>
        <div className="receipt-heading">
          <h3 id={id}>Receipt image{!preview && <small> (optional)</small>}</h3>
          {(preview || status) && <button type="button" aria-label="Remove image" onClick={reset}>Remove</button>}
        </div>
        <div className="receipt-controls">
          <button type="button" onClick={() => void choose()}>Paste Image</button>
          <button type="button" onClick={() => picker.current?.click()}>Choose Image</button>
          <input ref={picker} type="file" aria-label="Receipt image file" hidden accept={formats.join(',')}
            onChange={event => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (file) void choose(file)
            }} />
        </div>
        {preview ? (
          <button type="button" className="receipt-preview" aria-expanded={expanded}
            aria-label={expanded ? 'Shrink receipt image' : 'Enlarge receipt image'} onClick={() => setExpanded(!expanded)}>
            <img src={preview} alt="Receipt image preview" />
          </button>
        ) : <small>PNG, JPEG, or WebP up to 8 MB and 16 megapixels.</small>}
        <ReceiptScannerControls method={method} onMethod={setMethod} hasImage={!!receipt}
          busy={busy} onScan={scanOpenAI} />
        {error && <p role="alert">{error}</p>}
        {!suggestions && status && <p role="status">{status}</p>}
      </section>
      {suggestions && <section className="receipt-results" aria-label="Receipt suggestions">
        <p role="status">{status}</p>
        <div className="receipt-suggestions">
          {fields.map(([field, label]) => {
            const value = field === 'bank' && bank ? bank : suggestions[field]
            if (!value) return null
            const help = field === 'bank' ? bankHelp : ''
            const valueId = id + '-' + field
            return (
              <button type="button" key={field} disabled={!!help} aria-label={'Use ' + label}
                aria-describedby={valueId} onClick={() => {
                  onApply(field, value)
                  setStatus('Applied suggested ' + label + '.')
                }}>
                <small>{label}</small>
                {!help && <span>Use</span>}
                <span id={valueId}>{display(field, value)}{help && <small>{help}</small>}</span>
              </button>
            )
          })}
        </div>
      </section>}
    </>
  )
}
