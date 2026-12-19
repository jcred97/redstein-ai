import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import type { ChatGPTModel } from '../../bridge/models'
import { useOllamaModels } from '../../shared/hooks/useOllamaModels'
import { modelName } from '../../shared/modelName'
import { ProviderIcon, ProviderStrip, type Provider } from '../../shared/ui/ProviderStrip'
import type { LocalChoice } from './useChatBinding'
import type { ChatModelSelection } from './useChatModel'
import { useChatGPTModels } from './useChatGPTModels'
import { useCodexModels } from './useCodexModels'
import { ollamaModelLabels, ollamaModelName } from './ollamaModelLabels'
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
  localOnly?: boolean
  apiAllowed: boolean
  localChoice?: LocalChoice
  onLocalModelChange?: (choice: LocalChoice) => void
  planModel?: ChatGPTModel
  planAccountKey?: string
  linkedAccountKey?: string
  isChatGPT: boolean
  planMode?: 'chat' | 'codex'
  onPlanModelChange?: (model: ChatGPTModel, accountKey: string, effort?: string) => void
  onPlanCatalogChange?: (model?: ChatGPTModel, error?: string) => void
}

type ModelPickerProps = PlanPickerProps & {
  selection: ChatModelSelection
  model: string
  onChoose: (value: string) => void
  disabled: boolean
}

export function ModelPicker({ selection, model, onChoose, disabled, planModel, isChatGPT, localOnly, apiAllowed, localChoice, onLocalModelChange,
  planAccountKey, linkedAccountKey, onPlanModelChange, onPlanCatalogChange }: ModelPickerProps) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [provider, setProvider] = useState<Provider>('OpenAI')
  const [localRequested, setLocalRequested] = useState(false)
  const ollama = useOllamaModels(localRequested)
  const currentConnection = (!apiAllowed && !localOnly) || isChatGPT ? 'ChatGPT' : 'OpenAI API'
  const localProvider = localChoice?.connection === 'ollama-uncensored' ? 'Uncensored' : 'Local'
  const [connection, setConnection] = useState<typeof connections[number]>()
  const preview = provider === 'Anthropic' || provider === 'Google'
  const local = provider === 'Local' || provider === 'Uncensored'
  const browsingPlan = provider === 'OpenAI' && connection === 'ChatGPT'
  const cloudLocked = provider === 'OpenAI' && !!localOnly
  const blockedApi = provider === 'OpenAI' && connection === 'OpenAI API' && !apiAllowed
  const blockedPlan = browsingPlan && currentConnection !== 'ChatGPT' && !onPlanModelChange
  const chatGPT = useChatGPTModels(browsingPlan && !localOnly, !!onPlanModelChange, linkedAccountKey)
  const catalog = local ? ollama : browsingPlan ? chatGPT : selection
  const blocked = blockedApi || cloudLocked
  const { error, loading } = blocked ? { error: '', loading: false } : catalog
  const label = localChoice?.model ? ollamaModelName(localChoice.model)
    : planModel?.displayName ?? (model ? modelName(model) : 'Select model')
  const selected = local ? localChoice?.model : browsingPlan ? planModel?.slug : model
  const readOnly = preview || blocked || (local && !onLocalModelChange) ||
    (browsingPlan && (!chatGPT.preference || !onPlanModelChange))
  const disabledModel = (slug: string) => readOnly || (local && /embed/i.test(slug))
  const names = preview ? previewModels[provider] : apiAllowed ? selection.list?.models : undefined
  const category = provider === 'Uncensored' ? 'uncensored' : 'standard'
  const models: (ChatGPTModel & { detail?: string })[] | null | undefined = local
    ? ollama.models && ollamaModelLabels(ollama.models.filter(item => item.category === category))
    : browsingPlan ? chatGPT.models : names?.map(slug => ({ slug, displayName: modelName(slug) }))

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
    if (next === 'OpenAI API' && apiAllowed && !selection.list && !selection.loading) void selection.loadModels()
  }

  function refreshModels() {
    if (local) ollama.refresh()
    else if (browsingPlan) chatGPT.refresh()
    else if (apiAllowed) void selection.loadModels(true)
  }

  function choose(value: ChatGPTModel) {
    if (disabledModel(value.slug) || disabled) return
    if (local) {
      onLocalModelChange?.({ connection: provider === 'Local' ? 'ollama' : 'ollama-uncensored', model: value.slug })
    } else if (browsingPlan) {
      if (!chatGPT.preference || !onPlanModelChange) return
      onPlanModelChange(value, chatGPT.preference.accountKey, chatGPT.preference.efforts?.[value.slug])
    } else onChoose(value.slug)
    setConnection(undefined)
    setLocalRequested(false)
    setQuery('')
    menu.current?.hidePopover()
  }

  return (
    <div className="model-picker">
      <button type="button" className="model-trigger" popoverTarget={id} disabled={disabled}
        onClick={() => {
          if (!connection && localChoice) {
            setProvider(localProvider)
            setLocalRequested(true)
          }
          setConnection(connection ? undefined : currentConnection)
        }}
        aria-label={model || planModel || localChoice?.model ? `Select model, current model ${label}` : label}
        title={localChoice?.model || label}>
        {localChoice && <ProviderIcon provider={localProvider} />}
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
            <button type="button" disabled={blocked || loading} onClick={refreshModels}>
              {loading ? 'Loading…' : error ? 'Retry' : 'Refresh'}
            </button>
          )}
        </div>
        <ProviderStrip variant="models" selected={provider} onSelect={next => {
          if (next === provider) return
          if (next === 'Local' || next === 'Uncensored') setLocalRequested(true)
          if (next === 'OpenAI' && localChoice && apiAllowed && !selection.list && !selection.loading) void selection.loadModels()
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
        <ModelSearch search={search} query={query} setQuery={setQuery} models={models}
          selected={selected} saved={browsingPlan ? chatGPT.preference?.model : undefined} blocked={blocked}
          localCategory={local ? category : undefined} loading={!preview && loading} error={preview ? '' : error}
          disabledModel={disabledModel} choose={choose} />
        {cloudLocked ? (
          <p className="plan-chat-note" role="status">This chat is local only because it used an Uncensored or Abliterated model. Start a new chat to use cloud models.</p>
        ) : (blockedApi || blockedPlan) && (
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

type ModelSearchProps = {
  search: React.RefObject<HTMLInputElement | null>
  query: string
  setQuery: (value: string) => void
  models?: (ChatGPTModel & { detail?: string })[] | null
  selected?: string
  saved?: string | null
  blocked?: boolean
  localCategory?: string
  loading: boolean
  error?: string
  disabledModel: (slug: string) => boolean
  choose: (model: ChatGPTModel) => void
}

function ModelSearch({ search, query, setQuery, models, selected, saved, blocked, localCategory,
  loading, error, disabledModel, choose }: ModelSearchProps) {
  const filter = query.trim().toLowerCase()
  const matches = models?.filter(({ slug, displayName }) =>
    slug.toLowerCase().includes(filter) || displayName.toLowerCase().includes(filter))

  return (
    <>
      <div className="model-search">
        <span aria-hidden="true">{'\uE721'}</span>
        <input ref={search} type="search" aria-label="Search models" placeholder="Search models" disabled={blocked}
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
      {!blocked && <div className="model-options">
        {loading && !models && <p role="status" className="model-loading">Loading models…</p>}
        {error && <p role="alert">{error}</p>}
        {models?.length === 0 && <p role="status">{localCategory ? `No ${localCategory} models installed.` : 'No compatible models available.'}</p>}
        {!!models?.length && !matches?.length && <p role="status">No matching models</p>}
        {matches?.map(item => {
          const unavailable = disabledModel(item.slug)
          return (
            <button key={item.slug} type="button" title={localCategory ? item.slug : undefined} disabled={unavailable}
              aria-pressed={unavailable ? undefined : selected === item.slug} onClick={() => choose(item)}>
              <span>{item.displayName}{item.detail && <small aria-hidden="true">{item.detail}</small>}</span>
              {selected === item.slug ? <span aria-hidden="true">✓</span> :
                saved === item.slug && <small aria-hidden="true">Saved</small>}
            </button>
          )
        })}
      </div>}
    </>
  )
}

type CodexModelPickerProps = {
  model?: ChatGPTModel
  disabled: boolean
  onChoose: (model: ChatGPTModel, accountKey: string) => void
}

export function CodexModelPicker({ model, disabled, onChoose }: CodexModelPickerProps) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const catalog = useCodexModels(open)
  const label = model?.displayName ?? 'Select model'

  async function choose(value: ChatGPTModel) {
    if (!catalog.preference || disabled || saving) return
    const { accountKey } = catalog.preference
    setSaving(true)
    setSaveError('')
    const result = await window.codexModelPreference.save(accountKey, value.slug).catch(() => null)
    setSaving(false)
    if (!result || !('ok' in result)) {
      setSaveError('Could not save your Codex model. Select a model to try again.')
      return
    }
    if (!menu.current || !search.current || search.current.disabled) return
    onChoose(value, accountKey)
    menu.current.hidePopover()
    setOpen(false)
  }

  return (
    <div className="model-picker">
      <button type="button" className="model-trigger" popoverTarget={id} disabled={disabled}
        aria-label={model ? `Select model, current model ${label}` : label} title={label}
        onClick={() => setOpen(!open)}>{label}</button>
      <div id={id} ref={menu} popover="auto" className="model-menu" role="group" aria-label="Select model"
        onKeyDown={navigateOptions} onToggle={event => {
          if (event.newState === 'open') search.current?.focus()
          else {
            setOpen(false)
            setQuery('')
            setSaveError('')
          }
        }}>
        <div className="model-menu-header">
          <strong>Select model</strong>
          <button type="button" disabled={saving || catalog.loading} onClick={() => {
            setSaveError('')
            catalog.refresh()
          }}>
            {catalog.loading ? 'Loading…' : catalog.error ? 'Retry' : 'Refresh'}
          </button>
        </div>
        <ModelSearch search={search} query={query} setQuery={setQuery} models={catalog.models}
          selected={model?.slug} saved={catalog.preference?.model} blocked={disabled}
          loading={catalog.loading} error={catalog.error || saveError}
          disabledModel={() => saving || disabled} choose={choose} />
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
