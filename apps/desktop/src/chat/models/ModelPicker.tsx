import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import type { ChatGPTModel } from '../../bridge/models'
import { useOllamaModels } from '../../shared/hooks/useOllamaModels'
import { modelName } from '../../shared/modelName'
import { ProviderStrip, type Provider } from '../../shared/ui/ProviderStrip'
import type { ChatModelSelection } from './useChatModel'
import { useChatGPTModels } from './useChatGPTModels'
import { ollamaModelLabels } from './ollamaModelLabels'
import './ModelPicker.css'

const connections = ['OpenAI API', 'ChatGPT'] as const

const previewModels = {
  Anthropic: ['Claude Sonnet', 'Claude Opus', 'Claude Haiku'],
  Google: ['Gemini Flash', 'Gemini Pro'],
}

const effortLabels: Record<string, string> = {
  none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra High', max: 'Max',
}
const effortHints: Record<string, string> = {
  none: 'Skip reasoning', minimal: 'Simple tasks', low: 'Quick questions', medium: 'Everyday tasks',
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

export type PlanPickerProps = {
  planModel?: ChatGPTModel
  planAccountKey?: string
  linkedAccountKey?: string
  planNotice?: string
  onPlanModelChange?: (model: ChatGPTModel, accountKey: string, effort?: string) => void
  onPlanCatalogChange?: (model?: ChatGPTModel, error?: string) => void
}

type ModelPickerProps = PlanPickerProps & {
  selection: ChatModelSelection
  model: string
  onChoose: (value: string) => void
  disabled: boolean
}

export function ModelPicker({ selection, model, onChoose, disabled, planModel, planNotice,
  planAccountKey, linkedAccountKey, onPlanModelChange, onPlanCatalogChange }: ModelPickerProps) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [provider, setProvider] = useState<Provider>('OpenAI')
  const [localRequested, setLocalRequested] = useState(false)
  const ollama = useOllamaModels(localRequested)
  const currentConnection = planModel || planNotice ? 'ChatGPT' : 'OpenAI API'
  const [connection, setConnection] = useState<typeof connections[number]>()
  const preview = provider === 'Anthropic' || provider === 'Google'
  const local = provider === 'Local' || provider === 'Uncensored'
  const browsingPlan = provider === 'OpenAI' && connection === 'ChatGPT'
  const blockedApi = provider === 'OpenAI' && connection === 'OpenAI API' && !!linkedAccountKey
  const blockedPlan = browsingPlan && currentConnection !== 'ChatGPT' && !onPlanModelChange
  const chatGPT = useChatGPTModels(browsingPlan, !!onPlanModelChange, linkedAccountKey)
  const catalog = local ? ollama : browsingPlan ? chatGPT : selection
  const { error, loading } = blockedApi ? { error: '', loading: false } : catalog
  const label = planModel?.displayName ?? (model ? modelName(model) : 'Select model')
  const selected = browsingPlan ? planModel?.slug : model
  const readOnly = provider !== 'OpenAI' || blockedApi || (browsingPlan && (!onPlanModelChange || !chatGPT.preference))
  const filter = query.trim().toLowerCase()
  const names = preview ? previewModels[provider] : linkedAccountKey ? undefined : selection.list?.models
  const category = provider === 'Uncensored' ? 'uncensored' : 'standard'
  const models: (ChatGPTModel & { detail?: string })[] | null | undefined = local
    ? ollama.models && ollamaModelLabels(ollama.models.filter(item => item.category === category))
    : browsingPlan ? chatGPT.models : names?.map(slug => ({ slug, displayName: modelName(slug) }))
  const matches = models?.filter(({ slug, displayName }) =>
    slug.toLowerCase().includes(filter) || displayName.toLowerCase().includes(filter))

  useEffect(() => {
    if (!browsingPlan || !planModel) return
    if (chatGPT.error) return onPlanCatalogChange?.(undefined, chatGPT.error)
    if (!chatGPT.preference || !chatGPT.models) return
    const updated = chatGPT.preference.accountKey === planAccountKey
      ? chatGPT.models.find(item => item.slug === planModel.slug) : undefined
    if (updated !== planModel) onPlanCatalogChange?.(updated)
  }, [browsingPlan, planModel, planAccountKey, chatGPT.error, chatGPT.preference, chatGPT.models, onPlanCatalogChange])

  function switchConnection(next: typeof connections[number]) {
    if (connection === next) return
    setConnection(next)
    setQuery('')
    if (next === 'OpenAI API' && !linkedAccountKey && !selection.list && !selection.loading) void selection.loadModels()
  }

  function refreshModels() {
    if (local) ollama.refresh()
    else if (browsingPlan) chatGPT.refresh()
    else if (!linkedAccountKey) void selection.loadModels(true)
  }

  function choose(value: ChatGPTModel) {
    if (readOnly || disabled) return
    if (browsingPlan) {
      if (!chatGPT.preference || !onPlanModelChange) return
      onPlanModelChange(value, chatGPT.preference.accountKey, chatGPT.preference.efforts?.[value.slug])
    } else onChoose(value.slug)
    setConnection(undefined)
    setQuery('')
    menu.current?.hidePopover()
  }

  return (
    <div className="model-picker">
      <button type="button" className="model-trigger" popoverTarget={id} disabled={disabled}
        onClick={() => setConnection(connection ? undefined : currentConnection)}
        aria-label={model || planModel ? `Select model, current model ${label}` : label} title={label}>
        {label}
      </button>
      <div id={id} ref={menu} popover="auto" className="model-menu" role="group" aria-label="Select model"
        style={{ '--model-rows': Math.max(3, models?.length ?? 0) } as React.CSSProperties}
        onKeyDown={navigateOptions} onToggle={event => {
          if (event.newState === 'open') search.current?.focus()
          else {
            setQuery('')
            setProvider('OpenAI')
            setLocalRequested(false)
            setConnection(undefined)
          }
        }}>
        <div className="model-menu-header">
          <strong>Select model</strong>
          {preview ? <small className="preview-label">Preview only</small> : (
            <button type="button" disabled={blockedApi || loading} onClick={refreshModels}>
              {loading ? 'Loading…' : error ? 'Retry' : 'Refresh'}
            </button>
          )}
        </div>
        <ProviderStrip variant="models" selected={provider} onSelect={next => {
          if (next === provider) return
          if (next === 'Local' || next === 'Uncensored') setLocalRequested(true)
          setProvider(next)
          setConnection(currentConnection)
          setQuery('')
        }} />
        {provider === 'OpenAI' && (
          <div className="model-connections" role="group" aria-label="OpenAI connection">
            {connections.map(name => (
              <button key={name} type="button" aria-pressed={connection === name}
                onClick={() => switchConnection(name)}>{name}</button>
            ))}
          </div>
        )}
        <div className="model-search">
          <span aria-hidden="true">{'\uE721'}</span>
          <input ref={search} type="search" aria-label="Search models" placeholder="Search models" disabled={blockedApi}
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
        {!blockedApi && <div className="model-options" key={provider === 'OpenAI' ? connection : provider}>
          {!preview && loading && !models && <p role="status" className="model-loading">Loading models…</p>}
          {!preview && error && <p role="alert">{error}</p>}
          {models?.length === 0 && <p role="status">{local ? `No ${category} models installed.` : 'No compatible models available.'}</p>}
          {!!models?.length && !matches?.length && <p role="status">No matching models</p>}
          {matches?.map(item => readOnly ? (
            <button key={item.slug} type="button" disabled title={local ? item.slug : undefined}>
              <span>{item.displayName}{item.detail && <small aria-hidden="true">{item.detail}</small>}</span>
            </button>
          ) : (
            <button key={item.slug} type="button" aria-pressed={selected === item.slug} onClick={() => choose(item)}>
              <span>{item.displayName}</span>
              {selected === item.slug ? <span aria-hidden="true">✓</span> :
                browsingPlan && chatGPT.preference?.model === item.slug && <small aria-hidden="true">Saved</small>}
            </button>
          ))}
        </div>}
        {local && !!models?.length && <p className="plan-chat-note">Installed in Ollama. Local chat isn’t available yet.</p>}
        {(blockedApi || blockedPlan) && (
          <p className="plan-chat-note" role="status">
            <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="7" />
              <path d="M8 7v5M8 4v1.5" strokeWidth="1.5" />
            </svg>
            {blockedApi ? 'Start a new chat to select an OpenAI API model.' : 'Start a new chat to select a ChatGPT model.'}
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
