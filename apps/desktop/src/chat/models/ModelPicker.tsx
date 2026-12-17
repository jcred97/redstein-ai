import { useId, useRef, useState, type KeyboardEvent } from 'react'
import { modelName } from '../../shared/modelName'
import { ProviderStrip, type Provider } from '../../shared/ui/ProviderStrip'
import type { ChatModelSelection } from './useChatModel'
import { useChatGPTModels } from './useChatGPTModels'
import './ModelPicker.css'

const connections = ['OpenAI API', 'ChatGPT'] as const

const previewModels = {
  Anthropic: ['Claude Sonnet', 'Claude Opus', 'Claude Haiku'],
  Google: ['Gemini Flash', 'Gemini Pro'],
}

const effortLabels: Record<string, string> = {
  none: 'None', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra High', max: 'Max',
}
const effortHints: Record<string, string> = {
  none: 'Skip reasoning', low: 'Quick questions', medium: 'Everyday tasks',
  high: 'Complex tasks', xhigh: 'Deeper analysis', max: 'Most demanding tasks',
}

function navigateOptions(event: KeyboardEvent<HTMLDivElement>) {
  if (event.nativeEvent.isComposing || !['ArrowUp', 'ArrowDown'].includes(event.key)) return
  const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(
    ':scope > button[aria-pressed], .model-options > button[aria-pressed]'
  ))
  if (!options.length) return
  event.preventDefault()
  const index = options.findIndex(option => option === event.target)
  const next = event.key === 'ArrowDown' ? index + 1 : Math.max(index, 0) - 1
  options[(next + options.length) % options.length].focus()
}

type ModelPickerProps = {
  selection: ChatModelSelection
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
  const [connection, setConnection] = useState<typeof connections[number]>('OpenAI API')
  const preview = provider !== 'OpenAI'
  const browsingPlan = !preview && connection === 'ChatGPT'
  const chatGPT = useChatGPTModels(browsingPlan)
  const { error, loading } = browsingPlan ? chatGPT : selection
  const label = model ? modelName(model) : 'Select model'
  const filter = query.trim().toLowerCase()
  const names = preview ? previewModels[provider] : selection.list?.models
  const models = browsingPlan ? chatGPT.models : names?.map(slug => ({ slug, displayName: modelName(slug) }))
  const matches = models?.filter(({ slug, displayName }) =>
    slug.toLowerCase().includes(filter) || displayName.toLowerCase().includes(filter))

  function refreshModels() {
    if (browsingPlan) chatGPT.refresh()
    else void selection.loadModels(true)
  }

  function choose(value: string) {
    if (preview || browsingPlan) return
    onChoose(value)
    setQuery('')
    menu.current?.hidePopover()
  }

  return (
    <div className="model-picker">
      <button type="button" className="model-trigger" popoverTarget={id} disabled={disabled}
        aria-label={model ? `Select model, current model ${label}` : label} title={label}>
        {label}
      </button>
      <div id={id} ref={menu} popover="auto" className="model-menu" role="group" aria-label="Select model"
        style={{ '--model-rows': Math.max(3, models?.length ?? 0) } as React.CSSProperties}
        onKeyDown={navigateOptions} onToggle={event => {
          if (event.newState === 'open') search.current?.focus()
          else {
            setQuery('')
            setProvider('OpenAI')
            setConnection('OpenAI API')
          }
        }}>
        <div className="model-menu-header">
          <strong>Select model</strong>
          {preview ? <small className="preview-label">Preview only</small> : (
            <button type="button" disabled={loading} onClick={refreshModels}>
              {loading ? 'Loading…' : error ? 'Retry' : 'Refresh'}
            </button>
          )}
        </div>
        <ProviderStrip selected={provider} onSelect={next => {
          if (next === provider) return
          setProvider(next)
          setConnection('OpenAI API')
          setQuery('')
        }} />
        {!preview && (
          <div className="model-connections" role="group" aria-label="OpenAI connection">
            {connections.map(name => (
              <button key={name} type="button" aria-pressed={connection === name} onClick={() => {
                if (connection === name) return
                setConnection(name)
                setQuery('')
              }}>{name}</button>
            ))}
          </div>
        )}
        <div className="model-search">
          <span aria-hidden="true">{'\uE721'}</span>
          <input ref={search} type="search" aria-label="Search models" placeholder="Search models"
            value={query} onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              event.preventDefault()
              if (matches?.length === 1) choose(matches[0].slug)
            }} />
          {query && <button type="button" aria-label="Clear search" onClick={() => {
            setQuery('')
            search.current?.focus()
          }}>×</button>}
        </div>
        <div className="model-options" key={preview ? provider : connection}>
          {!preview && loading && !models && <p role="status" className="model-loading">Loading models…</p>}
          {!preview && error && <p role="alert">{error}</p>}
          {models?.length === 0 && <p role="status">No compatible models available.</p>}
          {!!models?.length && !matches?.length && <p role="status">No matching models</p>}
          {matches?.map(({ slug, displayName }) => preview || browsingPlan ? (
            <button key={slug} type="button" disabled>{displayName}</button>
          ) : (
            <button key={slug} type="button" aria-pressed={model === slug} onClick={() => choose(slug)}>
              <span>{displayName}</span>
              {model === slug && <span aria-hidden="true">✓</span>}
            </button>
          ))}
        </div>
        {browsingPlan && (
          <p className="plan-chat-note">
            <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="7" />
              <path d="M8 7v5M8 4v1.5" strokeWidth="1.5" />
            </svg>
            ChatGPT plan chat isn’t available yet.
          </p>
        )}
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
