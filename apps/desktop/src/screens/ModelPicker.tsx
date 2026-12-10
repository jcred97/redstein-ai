import { useCallback, useEffect, useId, useRef, useState } from 'react'
import './ModelPicker.css'

type ModelList = { models: string[]; default_model: string }

declare global {
  interface Window {
    listOpenAIModels(refresh?: boolean): Promise<ModelList | { error: string }>
    onOpenAIModelsChanged(callback: () => void): () => void
  }
}

const preference = 'openai.chatModel'

export function useChatModel(active: boolean) {
  const [model, setModel] = useState('')
  const [list, setList] = useState<ModelList | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const pending = useRef<number | null>(null)

  function chooseModel(value: string) {
    setModel(value)
    localStorage.setItem(preference, value)
  }

  const loadModels = useCallback(async (refresh = false) => {
    if (pending.current !== null) return
    setLoading(true)
    setError('')
    const timer = window.setTimeout(() => {
      pending.current = null
      setLoading(false)
      setError('Loading models timed out. Please retry.')
    }, 30000)
    pending.current = timer
    try {
      const response = await window.listOpenAIModels(refresh)
      if (pending.current !== timer) return
      if ('error' in response) {
        setError(response.error)
        return
      }
      const saved = localStorage.getItem(preference) ?? ''
      if (saved && !response.models.includes(saved)) chooseModel('')
      else setModel(saved)
      setList(response)
    } catch {
      if (pending.current === timer) setError('Could not load models. Please retry.')
    } finally {
      if (pending.current === timer) {
        window.clearTimeout(timer)
        pending.current = null
        setLoading(false)
      }
    }
  }, [])

  useEffect(() => {
    function cancelRequest() {
      if (pending.current !== null) window.clearTimeout(pending.current)
      pending.current = null
    }
    const unsubscribe = window.onOpenAIModelsChanged?.(() => {
      cancelRequest()
      setList(null)
      setError('')
      setLoading(false)
      if (active) void loadModels()
    })
    if (active) void loadModels()
    return () => {
      cancelRequest()
      unsubscribe?.()
    }
  }, [active, loadModels])

  const available = !!list?.models.includes(model || list.default_model)
  return { model, list, error, loading, available, chooseModel, loadModels }
}

type ModelPickerProps = {
  selection: ReturnType<typeof useChatModel>
  disabled: boolean
}

export function ModelPicker({ selection, disabled }: ModelPickerProps) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const { model, list, error, loading, available, chooseModel, loadModels } = selection
  const label = available ? model || 'Default' : 'Select model'

  function option(value: string, detail?: string) {
    return (
      <button key={value} type="button" aria-pressed={model === value} onClick={() => {
        chooseModel(value)
        menu.current?.hidePopover()
      }}>
        <span>{value || 'Default'}{detail && <small>{detail}</small>}</span>
        {model === value && <span aria-hidden="true">✓</span>}
      </button>
    )
  }

  return (
    <div className="model-picker">
      <button type="button" className="model-trigger" popoverTarget={id} disabled={disabled}
        aria-label={available ? `Select model, current model ${label}` : label} title={label}>
        {label}
      </button>
      <div id={id} ref={menu} popover="auto" className="model-menu" role="group" aria-label="Select model">
        <div className="model-menu-header">
          <small>Select model</small>
          <button type="button" disabled={loading} onClick={() => void loadModels(true)}>
            {error ? 'Retry' : 'Refresh'}
          </button>
        </div>
        {list?.models.includes(list.default_model) && option('', list.default_model)}
        {loading && !list && <p role="status" className="model-loading">Loading models…</p>}
        {error && <p role="alert">{error}</p>}
        {list && !list.models.length && <p role="status">No compatible models available.</p>}
        {list?.models.map(value => option(value))}
      </div>
    </div>
  )
}
