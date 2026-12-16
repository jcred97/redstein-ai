import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import './ModelPicker.css'
import { ProviderStrip, previewModels, type Provider } from './ProviderStrip'

type ModelList = { models: string[]; reasoning_efforts: Record<string, string[]> }

declare global {
  interface Window {
    listOpenAIModels(refresh?: boolean): Promise<ModelList | { error: string }>
    onOpenAIModelsChanged(callback: () => void): () => void
  }
}

const preference = 'openai.chatModel'
const effortPreference = (model: string) => `openai.reasoningEffort.${model}`
const effortLabels: Record<string, string> = {
  none: 'None', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra High', max: 'Max',
}
const effortHints: Record<string, string> = {
  none: 'Skip reasoning', low: 'Quick questions', medium: 'Everyday tasks',
  high: 'Complex tasks', xhigh: 'Deeper analysis', max: 'Most demanding tasks',
}

function navigateOptions(event: KeyboardEvent<HTMLDivElement>) {
  if (event.nativeEvent.isComposing || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
  const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(':scope > button[aria-pressed]'))
  if (!options.length) return
  event.preventDefault()
  const index = options.findIndex(option => option === event.target)
  const next = event.key === 'ArrowDown' ? index + 1 : Math.max(index, 0) - 1
  options[(next + options.length) % options.length].focus()
}

export function useChatModel(active: boolean) {
  const [lastSent, setLastSent] = useState(() => localStorage.getItem(preference) ?? '')
  const [lastEfforts, setLastEfforts] = useState<Record<string, string>>({})
  const [list, setList] = useState<ModelList | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const pending = useRef<number | null>(null)

  function rememberModel(value: string, effort: string | undefined) {
    setLastSent(value)
    localStorage.setItem(preference, value)
    if (effort) {
      setLastEfforts(previous => ({ ...previous, [value]: effort }))
      localStorage.setItem(effortPreference(value), effort)
    }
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
      if (saved && !response.models.includes(saved)) {
        localStorage.removeItem(preference)
        setLastSent('')
      }
      const efforts: Record<string, string> = {}
      for (const model of response.models) {
        const choices = response.reasoning_efforts[model] ?? []
        if (!choices.length) continue
        const savedEffort = localStorage.getItem(effortPreference(model))
        if (savedEffort && choices.includes(savedEffort)) efforts[model] = savedEffort
      }
      setLastEfforts(efforts)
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

  return { lastSent, lastEfforts, list, error, loading, rememberModel, loadModels }
}

export function modelName(id: string) {
  return id.replace(/^gpt-/, 'GPT-')
    .replace(/-([a-z]+)/g, (_, word: string) => ' ' + word[0].toUpperCase() + word.slice(1))
    .replace(/-(\d{4}-\d{2}-\d{2})$/, ' ($1)')
}

type ModelPickerProps = {
  selection: ReturnType<typeof useChatModel>
  model: string
  onChoose: (value: string) => void
  disabled: boolean
}

export function ModelPicker({ selection, model, onChoose, disabled }: ModelPickerProps) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [provider, setProvider] = useState<Provider>('OpenAI')
  const { list, error, loading, loadModels } = selection
  const label = model ? modelName(model) : 'Select model'
  const filter = query.trim().toLowerCase()
  const preview = provider !== 'OpenAI'
  const models = preview ? previewModels[provider] : list?.models
  const matches = models?.filter(value => value.includes(filter) || modelName(value).toLowerCase().includes(filter))

  function choose(value: string) {
    if (preview) return
    onChoose(value)
    setQuery('')
    menu.current?.hidePopover()
  }

  function option(value: string) {
    if (preview) return <button key={value} type="button" disabled>{value}</button>
    return (
      <button key={value} type="button" aria-pressed={model === value} onClick={() => choose(value)}>
        <span>{modelName(value)}</span>
        {model === value && <span aria-hidden="true">✓</span>}
      </button>
    )
  }

  return (
    <div className="model-picker">
      <button type="button" className="model-trigger" popoverTarget={id} disabled={disabled}
        aria-label={model ? `Select model, current model ${label}` : label} title={label}>
        {label}
      </button>
      <div id={id} ref={menu} popover="auto" className="model-menu" role="group" aria-label="Select model"
        style={{ '--model-rows': Math.max(3, list?.models.length ?? 0) } as React.CSSProperties}
        onKeyDown={navigateOptions} onToggle={event => {
          if (event.newState === 'open') search.current?.focus()
          else {
            setQuery('')
            setProvider('OpenAI')
          }
        }}>
        <div className="model-menu-header">
          <strong>Select model</strong>
          {preview ? <small className="preview-label">Preview only</small> : (
            <button type="button" disabled={loading} onClick={() => void loadModels(true)}>
              {loading ? 'Loading…' : error ? 'Retry' : 'Refresh'}
            </button>
          )}
        </div>
        <ProviderStrip selected={provider} onSelect={next => {
          if (next === provider) return
          setProvider(next)
          setQuery('')
        }} />
        <div className="model-search">
          <span aria-hidden="true">{'\uE721'}</span>
          <input ref={search} type="search" aria-label="Search models" placeholder="Search models"
            value={query} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              event.preventDefault()
              if (matches?.length === 1) choose(matches[0])
            }} />
          {query && <button type="button" aria-label="Clear search" onClick={() => {
            setQuery('')
            search.current?.focus()
          }}>×</button>}
        </div>
        {!preview && loading && !list && <p role="status" className="model-loading">Loading models…</p>}
        {!preview && error && <p role="alert">{error}</p>}
        {models?.length === 0 && <p role="status">No compatible models available.</p>}
        {!!models?.length && !matches?.length && <p role="status">No matching models</p>}
        {matches?.map(option)}
      </div>
    </div>
  )
}

type IntelligencePickerProps = {
  choices: string[]
  effort: string
  onChoose: (value: string) => void
  disabled: boolean
}

export function IntelligencePicker({ choices, effort, onChoose, disabled }: IntelligencePickerProps) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const label = effortLabels[effort] ?? effort
  return (
    <div className="model-picker intelligence-picker">
      <button type="button" className="model-trigger" popoverTarget={id} disabled={disabled}
        aria-label={`Intelligence level, ${label}`} title={`Intelligence level · ${label}`}>
        {label}
      </button>
      <div id={id} ref={menu} popover="auto" className="model-menu" role="group" aria-label="Intelligence level"
        onKeyDown={navigateOptions} onToggle={event => {
          if (event.newState === 'open') menu.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
        }}>
        <div className="model-menu-header"><strong>Intelligence level</strong></div>
        {choices.map(value => (
          <button key={value} type="button" aria-pressed={effort === value} aria-description={effortHints[value]} onClick={() => {
            onChoose(value)
            menu.current?.hidePopover()
          }}>
            <span>{effortLabels[value] ?? value}
              {effortHints[value] && <small aria-hidden="true">{effortHints[value]}</small>}
            </span>
            {effort === value && <span aria-hidden="true">✓</span>}
          </button>
        ))}
      </div>
    </div>
  )
}
