import { useEffect, useId, useState } from 'react'
import { modelName } from '../components/chat/ModelPicker'
import './ReceiptScannerControls.css'

type Method = 'openai' | 'local'
type Props = {
  method: Method | 'loading'
  onMethod: (method: Method) => void
  hasImage: boolean
  busy: boolean
  onScan: (model: string) => Promise<boolean>
}

const methodKey = 'finance.receiptMethod'
const modelKey = 'openai.receiptModel'

function preference(key: string) {
  try { return localStorage.getItem(key) ?? '' } catch { return '' }
}

export function ReceiptScannerControls({ method, onMethod, hasImage, busy, onScan }: Props) {
  const notice = useId()
  const [connected, setConnected] = useState<boolean>()
  const [models, setModels] = useState<string[]>([])
  const [model, setModel] = useState(() => preference(modelKey))
  const [loadMode, setLoadMode] = useState<'initial' | 'refresh' | 'ready'>('initial')
  const loading = loadMode !== 'ready'
  const [error, setError] = useState('')
  const [storageError, setStorageError] = useState(false)

  function remember(key: string, value: string) {
    try { localStorage.setItem(key, value) } catch { setStorageError(true) }
  }

  useEffect(() => {
    let request = 0
    async function checkSettings() {
      const current = ++request
      setConnected(undefined)
      setModels([])
      setLoadMode('initial')
      setError('')
      let available = false
      if (window.openAISettings) {
        const result = await window.openAISettings.status().catch(() => null)
        available = !!result && 'suffix' in result && !!result.suffix
      }
      if (current !== request) return
      setConnected(available)
      onMethod(available && preference(methodKey) !== 'local' ? 'openai' : 'local')
    }
    const unsubscribe = window.onOpenAIModelsChanged?.(checkSettings)
    void checkSettings()
    return () => { request++; unsubscribe?.() }
  }, [onMethod])

  useEffect(() => {
    if (!connected || method !== 'openai' || loadMode === 'ready') return
    let active = true
    async function load() {
      setError('')
      try {
        const result = await window.listReceiptModels(loadMode === 'refresh')
        if (!active) return
        if ('error' in result) return setError(result.error)
        const choices = result.models
        setModels(choices)
        if (!choices.length) return setError('No compatible receipt models are available for this key.')
        setModel(previous => previous || (choices.includes('gpt-6-luna') ? 'gpt-6-luna' : choices[0]))
      } catch {
        if (active) setError('Could not load receipt models. Refresh or switch to local OCR.')
      } finally {
        if (active) setLoadMode('ready')
      }
    }
    void load()
    return () => { active = false }
  }, [method, connected, loadMode])

  const selected = models.includes(model) ? model : ''
  return (
    <div className="receipt-scanner">
      <label>Scanning method
        <select value={method} onChange={event => {
          const next = event.target.value === 'openai' ? 'openai' : 'local'
          remember(methodKey, next)
          onMethod(next)
        }}>
          {method === 'loading' && <option value="loading" disabled>Checking settings…</option>}
          <option value="openai" disabled={!connected}>OpenAI Vision</option>
          <option value="local">Local OCR (Tesseract)</option>
        </select>
      </label>
      {method === 'local' && <small>Images are read automatically on this device.
        {connected === false && ' Connect OpenAI in Settings to use AI scanning.'}</small>}
      {method === 'openai' && connected && <>
        <label>Receipt model
          <select value={selected} disabled={busy || loading || !models.length}
            onChange={event => setModel(event.target.value)}>
            {!selected && <option value="" disabled>{loading ? 'Loading models…' : 'Choose a model'}</option>}
            {models.map(id => <option key={id} value={id}>{modelName(id)}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => setLoadMode('refresh')} disabled={busy || loading}>
          Refresh models
        </button>
        {error && <p role="alert">{error}</p>}
        {!!models.length && !selected && <p role="status">The previous model is unavailable. Choose another model.</p>}
        <div className="receipt-scan-action">
          <small id={notice}>Scanning sends this image to OpenAI using your saved key. API charges may apply.</small>
          <button type="button" aria-describedby={notice} disabled={!hasImage || busy || !selected || loading}
            onClick={async () => {
              if (await onScan(selected)) remember(modelKey, selected)
            }}>Scan with OpenAI</button>
        </div>
      </>}
      {storageError && <p role="status">Could not remember the scanner settings on this device.</p>}
    </div>
  )
}
