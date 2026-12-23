import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import type { ChatGPTModel } from '../../bridge/models'
import type { LocalConnection } from '../../bridge/chat'
import { isLlama, isUncensored } from './localConnections'
import { localLabel, useLocalPicker } from './useLocalChatModels'
import { modelName } from '../../shared/modelName'
import { ProviderIcon, ProviderStrip, type Provider } from '../../shared/ui/ProviderStrip'
import type { LocalChoice } from './useChatBinding'
import type { ChatModelSelection } from './useChatModel'
import { useCodingApiModels } from './useCodingApiModels'
import { useChatGPTModels } from './useChatGPTModels'
import { useCodexModels, useOrderedApiModels } from './useCodexModels'
import './ModelPicker.css'

const connections = ['ChatGPT', 'API'] as const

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
    ':scope > button[aria-pressed]:enabled, .model-options > button[aria-pressed]:enabled'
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
  allowLlama?: boolean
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
  apiOnly: boolean
  selection: ChatModelSelection
  model: string
  onChoose: (value: string) => void
  disabled: boolean
}

export function ModelPicker({ selection, model, onChoose, disabled, planModel, isChatGPT, localOnly, apiAllowed, apiOnly, localChoice, onLocalModelChange,
  planAccountKey, linkedAccountKey, onPlanModelChange, onPlanCatalogChange, allowLlama }: ModelPickerProps) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [provider, setProvider] = useState<Provider>('OpenAI')
  const [localRequested, setLocalRequested] = useState(false)
  const category = provider === 'Uncensored' ? 'uncensored' : 'standard'
  const localModels = useLocalPicker(localRequested, category, !!allowLlama, true)
  const currentLocal = localChoice?.model && !isUncensored(localChoice.connection)
  const emptyChoice = provider !== 'Local' ? undefined
    : localModels.checkingLibrary || (currentLocal && localModels.defaultOption) ? null : localModels.defaultOption
  const currentConnection = (!apiAllowed && !localOnly) || isChatGPT ? 'ChatGPT' : 'API'
  const localProvider = isUncensored(localChoice?.connection) ? 'Uncensored' : 'Local'
  const [connection, setConnection] = useState<typeof connections[number]>()
  const local = provider === 'Local' || provider === 'Uncensored'
  const browsingPlan = provider === 'OpenAI' && connection === 'ChatGPT'
  const cloudLocked = provider === 'OpenAI' && !!localOnly
  const blockedApi = provider === 'OpenAI' && connection === 'API' && !apiAllowed
  const blockedPlan = browsingPlan && currentConnection !== 'ChatGPT' && !onPlanModelChange
  const chatGPT = useChatGPTModels(browsingPlan && !localOnly, !!onPlanModelChange, linkedAccountKey)
  const catalog = local ? localModels : browsingPlan ? chatGPT : selection
  const blocked = blockedApi || cloudLocked
  const { error, loading } = blocked ? { error: '', loading: false } : catalog
  const label = localChoice?.model ? localLabel(localChoice)
    : planModel?.displayName ?? (model ? modelName(model) : 'Select model')
  const linkedApi = !!linkedAccountKey && !localChoice && !isChatGPT && !!model
  const selected = local ? localModels.selected(localChoice) : browsingPlan ? planModel?.slug : model
  const readOnly = blocked || (local && !onLocalModelChange) ||
    (browsingPlan && (!chatGPT.preference || !onPlanModelChange))
  const disabledModel = (slug: string) => readOnly || (local && /embed/i.test(slug))
  const apiModels = useOrderedApiModels(apiAllowed ? selection.list?.models : undefined)
  const models: (ChatGPTModel & { detail?: string })[] | null | undefined = local
    ? localModels.models
    : browsingPlan ? chatGPT.models
    : apiModels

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
    if (next === 'API' && apiAllowed && !selection.list && !selection.loading) void selection.loadModels()
  }

  function refreshModels() {
    if (local) localModels.refresh()
    else if (browsingPlan) chatGPT.refresh()
    else if (apiAllowed) void selection.loadModels(true)
  }

  function choose(value: ChatGPTModel) {
    if (disabledModel(value.slug) || disabled) return
    if (local) {
      localModels.choose(value.slug, onLocalModelChange)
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
        title={linkedApi ? `OpenAI API · ${label}` : isLlama(localChoice?.connection) ? label : localChoice?.model || label}>
        <ProviderIcon provider={localChoice ? localProvider : 'OpenAI'} />
        {linkedApi && 'API · '}{label}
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
          <strong>{apiOnly ? 'Select API model' : 'Select model'}</strong>
          <button type="button" disabled={blocked || loading} onClick={refreshModels}>
            {loading ? 'Loading…' : error ? 'Retry' : 'Refresh'}
          </button>
        </div>
        {!apiOnly && <ProviderStrip variant="models" selected={provider} onSelect={next => {
          if (next === provider) return
          if (next === 'Local' || next === 'Uncensored') setLocalRequested(true)
          if (next === 'OpenAI' && localChoice && apiAllowed && !selection.list && !selection.loading) void selection.loadModels()
          setProvider(next)
          setConnection(currentConnection)
          setQuery('')
        }} />}
        {!apiOnly && provider === 'OpenAI' && (
          <div className="model-connections" role="group" aria-label="ChatGPT connection">
            {connections.map(name => (
              <button key={name} type="button" aria-pressed={connection === name}
                onClick={() => switchConnection(name)}>{name}</button>
            ))}
          </div>
        )}
        <ModelSearch search={search} query={query} setQuery={setQuery} models={models}
          selected={selected} saved={browsingPlan ? chatGPT.preference?.model : undefined} blocked={blocked}
          localCategory={local ? category : undefined} loading={loading} error={error} emptyChoice={emptyChoice}
          disabledModel={disabledModel} choose={choose} />
        {cloudLocked ? (
          <p className="plan-chat-note" role="status">This chat is local only because it used an Uncensored or Abliterated model. Start a new chat to use cloud models.</p>
        ) : (blockedApi || blockedPlan) ? (
          <p className="plan-chat-note" role="status">
            <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" fill="none" aria-hidden="true">
              <circle cx="8" cy="8" r="7" />
              <path d="M8 7v5M8 4v1.5" strokeWidth="1.5" />
            </svg>
            {blockedApi ? 'Start a new chat to select an OpenAI API model.' : 'Start a new chat to select a ChatGPT model.'}
          </p>
        ) : provider === 'OpenAI' && connection === 'API' && (
          <p className="plan-chat-note">Sending uses your API key. API charges may apply.</p>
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
  emptyChoice?: ChatGPTModel | null
  loading: boolean
  error?: string
  disabledModel: (slug: string) => boolean
  choose: (model: ChatGPTModel) => void
}

function ModelSearch({ search, query, setQuery, models, selected, saved, blocked, localCategory, emptyChoice,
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
            if (!filter && emptyChoice !== undefined) {
              if (emptyChoice) choose(emptyChoice)
            } else if (matches?.length === 1) choose(matches[0])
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

type CodingSource = 'Codex' | 'API' | 'Local' | 'Uncensored'
const codingSources = {
  chatgpt: 'Codex', 'openai-api': 'API', ollama: 'Local', 'ollama-uncensored': 'Uncensored',
  'llama-cpp': 'Local', 'llama-cpp-uncensored': 'Uncensored',
} as const

type CodexModelPickerProps = {
  lockedConnection?: 'chatgpt' | 'openai-api' | LocalConnection
  linkedAccountKey?: string
  onCatalog: (accountKey: string, saved: string | null, models: ChatGPTModel[]) => void
  model?: ChatGPTModel
  localChoice?: LocalChoice
  localOnly?: boolean
  apiModel?: string
  onChooseApi?: (model: string) => void
  onChooseLocal?: (choice: LocalChoice) => void
  disabled: boolean
  onChoose: (model: ChatGPTModel, accountKey: string) => void
}

export function CodexModelPicker({ model, localChoice, localOnly, apiModel, disabled, lockedConnection, linkedAccountKey,
  onChoose, onChooseLocal, onChooseApi, onCatalog }: CodexModelPickerProps) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [source, setSource] = useState<CodingSource>()
  const [query, setQuery] = useState('')
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState('')
  const localModel = localChoice?.model
  const localProvider = localOnly || isUncensored(localChoice?.connection)
    ? 'Uncensored' : localChoice ? 'Local' : undefined
  const lockedSource = localOnly ? 'Uncensored' : lockedConnection && codingSources[lockedConnection]
  const initial = lockedSource ?? localProvider ?? (apiModel ? 'API' : 'Codex')
  const local = source === 'Local' || source === 'Uncensored'
  const category = source === 'Local' ? 'standard' : 'uncensored'
  const browsingApi = !local && source === 'API'
  const codex = useCodexModels(disabled || !!lockedConnection || initial !== 'Codex', onCatalog)
  const wrongAccount = lockedConnection === 'chatgpt' && codex.preference && codex.preference.accountKey !== linkedAccountKey
  const localModels = useLocalPicker(local, category, !lockedConnection)
  const api = useCodingApiModels()
  const apiModels = useOrderedApiModels(api.list?.models)
  const catalog = local ? localModels : browsingApi ? api : codex
  const models = local ? localModels.models : browsingApi ? apiModels : codex.models
  const label = localChoice ? localLabel(localChoice) : apiModel ? modelName(apiModel) : model?.displayName ?? 'Select model'

  function blocked(next: CodingSource) {
    return saving || (!!lockedSource && next !== lockedSource)
  }

  function browse(next?: CodingSource) {
    if (source === next || (next && blocked(next))) return
    setSource(next)
    setQuery('')
    setSaveError('')
  }

  function disabledModel(slug: string) {
    if (disabled || !source || blocked(source)) return true
    if (local) return !onChooseLocal || /embed/i.test(slug)
    if (browsingApi) return !onChooseApi || api.loading || !!api.error
    return !codex.preference || !!wrongAccount
  }

  async function choose(value: ChatGPTModel) {
    if (disabledModel(value.slug)) return
    if (local || browsingApi) {
      if (local) localModels.choose(value.slug, onChooseLocal)
      else onChooseApi?.(value.slug)
      menu.current?.hidePopover()
      browse()
      return
    }
    if (!codex.preference) return
    const { accountKey } = codex.preference
    if (lockedConnection === 'chatgpt') {
      onChoose(value, accountKey)
      menu.current?.hidePopover()
      browse()
      return
    }
    setSaving(true)
    setSaveError('')
    const result = await window.codexModelPreference.save(accountKey, value.slug).catch(() => null)
    setSaving(false)
    if (!result || !('ok' in result)) {
      setSaveError('Could not save your Codex model. Select a model to try again.')
      return
    }
    if (!menu.current || !search.current || search.current.disabled) return
    codex.remember(accountKey, value.slug)
    onChoose(value, accountKey)
    menu.current.hidePopover()
    browse()
  }

  return (
    <div className="model-picker">
      <button type="button" className="model-trigger" popoverTarget={id} disabled={disabled || saving || isLlama(lockedConnection)}
        aria-label={model || localModel || apiModel ? `Select model, current model ${label}` : label}
        title={isLlama(localChoice?.connection) ? label : localModel || label}
        onClick={() => browse(source ? undefined : initial)}>
        <ProviderIcon provider={localProvider ?? 'OpenAI'} />
        {label}
      </button>
      <div id={id} ref={menu} popover="auto" className="model-menu" role="group" aria-label="Select model"
        onKeyDown={navigateOptions} onToggle={event => {
          if (event.newState === 'open') search.current?.focus()
          else browse()
        }}>
        <div className="model-menu-header">
          <strong>Select model</strong>
          <button type="button" disabled={disabled || saving || catalog.loading || (!local && !browsingApi && codex.checking)} onClick={() => {
            setSaveError('')
            if (local) localModels.refresh()
            else if (browsingApi) void api.loadModels(true)
            else codex.refresh()
          }}>
            {catalog.loading ? 'Loading…' : catalog.error ? 'Retry' : 'Refresh'}
          </button>
        </div>
        <div className="provider-strip coding-providers" role="group" aria-label="AI providers">
          <button type="button" className="provider-tab" disabled={blocked('Codex') && blocked('API')} aria-pressed={!local} onClick={() => {
            if (local) browse(apiModel ? 'API' : 'Codex')
          }}>
            <ProviderIcon provider="OpenAI" />Codex
          </button>
          {(['Local', 'Uncensored'] as const).map(provider => (
            <button key={provider} type="button" className="provider-tab" disabled={blocked(provider)}
              aria-pressed={source === provider} onClick={() => browse(provider)}>
              <ProviderIcon provider={provider} />{provider}
            </button>
          ))}
        </div>
        {!local && (
          <div className="model-connections" role="group" aria-label="Codex connection">
            <button type="button" disabled={blocked('Codex')} aria-pressed={!browsingApi} onClick={() => browse('Codex')}>Codex</button>
            <button type="button" disabled={blocked('API')} aria-pressed={browsingApi} onClick={() => browse('API')}>API</button>
          </div>
        )}
        <ModelSearch search={search} query={query} setQuery={setQuery} models={models}
          selected={local ? localModels.selected(localChoice) : browsingApi ? apiModel : model?.slug}
          saved={source === 'Codex' && !lockedConnection ? codex.preference?.model : undefined}
          blocked={disabled || !!wrongAccount} localCategory={local ? category : undefined}
          loading={catalog.loading} error={catalog.error || saveError}
          disabledModel={disabledModel} choose={choose} />
        {wrongAccount && <p className="plan-chat-note">Sign in with the original ChatGPT account to change models.</p>}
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
  return <OptionPicker title="Intelligence level" className="intelligence-picker" choices={choices}
    value={effort} labels={effortLabels} hints={effortHints} onChoose={onChoose} disabled={disabled} />
}

export function OptionPicker<T extends string>({ title, className, choices, available = choices, value: selected, labels, hints, onChoose, disabled }: {
  title: string
  className: string
  choices: T[]
  available?: T[]
  value: T
  labels: Record<T, string>
  hints: Record<T, string>
  onChoose: (value: T) => void
  disabled: boolean
}) {
  const id = useId()
  const menu = useRef<HTMLDivElement>(null)
  const label = labels[selected] ?? selected
  return (
    <div className={`model-picker ${className}`}>
      <button type="button" className="model-trigger" popoverTarget={id} disabled={disabled}
        aria-label={`${title}, ${label}`} title={`${title} · ${label}`}>
        {label}
      </button>
      <div id={id} ref={menu} popover="auto" className="model-menu" role="group" aria-label={title}
        onKeyDown={navigateOptions} onToggle={event => {
          if (event.newState === 'open') menu.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus()
        }}>
        <div className="model-menu-header"><strong>{title}</strong></div>
        {choices.map(value => {
          const enabled = available.includes(value)
          const hint = enabled ? hints[value] : 'Unavailable for this model or connection'
          return (
            <button key={value} type="button" disabled={disabled || !enabled}
              aria-pressed={selected === value} aria-description={hint} onClick={() => {
                onChoose(value)
                menu.current?.hidePopover()
              }}>
              <span>{labels[value] ?? value}
                {hint && <small aria-hidden="true">{hint}</small>}
              </span>
              {selected === value && <span aria-hidden="true">✓</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
