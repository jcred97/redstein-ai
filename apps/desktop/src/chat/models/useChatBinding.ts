import { useEffect, useReducer, useState } from 'react'
import type { ChatGPTFailureReason, ChatMetadata, Exchange } from '../../bridge/chat'
import type { LocalChoice } from './localConnections'
import { canSendLocal, isLlama, isLocal, isOllama, isUncensored } from './localConnections'
import { findAskDefault, useLocalChoice } from './useLocalChatModels'
import type { ChatGPTModel, Speed } from '../../bridge/models'
import { useSpeed } from './useSpeed'
import { useCodexCatalog } from './useCodexModels'
import { modelName } from '../../shared/modelName'
import { connectionPreference, resolveEffort, savedEffort, type ChatModelSelection } from './useChatModel'

const unavailable = 'This ChatGPT model is currently unavailable.'

export type ApiChoice = { connection: 'openai-api'; model: string; effort?: string; speed?: Speed }
export type { LocalChoice } from './localConnections'
export type PlanRequest = (LocalChoice & { projectId?: string }) | {
  connection: 'chatgpt'; mode?: 'chat' | 'codex'; projectId?: string; accountKey: string; model: string; effort?: string; speed?: Speed
}
type Choice = ApiChoice | PlanChoice | LocalChoice
type PlanChoice = {
  connection: 'chatgpt'
  mode?: 'chat' | 'codex'
  automatic?: boolean
  accountKey?: string
  model?: ChatGPTModel
  effort?: string
  effortError?: string
  unbound?: boolean
  consent?: string
  binding?: boolean
  checking?: boolean
  recovery?: 'Retry' | 'Refresh models'
  notice?: string
}

function planEffort(plan: PlanChoice) {
  return resolveEffort(plan.model?.reasoningEfforts ?? [], plan.effort, plan.model?.defaultReasoningEffort)
}

function apiChoice(model: string): ApiChoice {
  return { connection: 'openai-api', model, effort: savedEffort(model) }
}

function newChatChoice(lastSent: string): Choice {
  const preference = localStorage.getItem(connectionPreference)
  if (isOllama(preference)) return { connection: isUncensored(preference) ? 'llama-cpp-uncensored' : 'llama-cpp', model: '' }
  if (isLlama(preference)) {
    return { connection: preference, model: localStorage.getItem(`${preference}.chatModel`) ?? '' }
  }
  if (preference === 'chatgpt') return { connection: 'chatgpt', checking: true }
  if (preference === 'openai-api' || lastSent) return apiChoice(lastSent)
  return { connection: 'chatgpt', checking: true, automatic: true }
}

async function restorePlan(choice: PlanChoice, isNew: boolean): Promise<PlanChoice | ApiChoice> {
  const blocked: PlanChoice = {
    ...choice, consent: undefined, checking: false, recovery: undefined,
    notice: 'Check your ChatGPT sign-in and plan access in AI connections.',
  }
  try {
    if (choice.automatic && !choice.accountKey) {
      const account = await window.chatGPTSignIn.account()
      if (!account || 'status' in account || !account.planAccess) return apiChoice('')
    }
    if (choice.mode === 'codex') {
      if (!choice.model || !choice.accountKey) return { ...blocked, notice: 'This chat has no saved Codex model or account. Start a new chat.' }
      const saved = await window.codexModelPreference.read()
      if ('error' in saved) return blocked
      if (saved.accountKey !== choice.accountKey) {
        return { ...blocked, notice: isNew ? 'This draft uses another ChatGPT account. Sign back in or select a model.'
          : 'This chat uses another ChatGPT account. Sign back in to continue.' }
      }
      return { ...choice, checking: false, notice: undefined }
    }
    const saved = await window.chatGPTModelPreference.read()
    if ('error' in saved) return blocked
    if (!choice.unbound && choice.accountKey && choice.accountKey !== saved.accountKey) {
      return { ...blocked, notice: isNew
        ? 'This draft uses another ChatGPT account. Sign back in or select a model.'
        : 'This chat uses another ChatGPT account. Sign back in to continue.' }
    }
    const slug = choice.model?.slug ?? saved.model
    if (!isNew && !choice.model) return { ...blocked, notice: 'This chat has no saved model. Start a new chat.' }
    if (!slug && !choice.automatic) return { connection: 'chatgpt', notice: 'Select a ChatGPT model.' }
    const selected = {
      ...blocked, accountKey: saved.accountKey,
      model: choice.model ?? (slug ? { slug, displayName: modelName(slug) } : undefined),
    }
    const catalog = await window.listChatGPTModels(!!choice.recovery).catch(() => null)
    if (!catalog || 'error' in catalog) return { ...selected, notice: 'Could not load ChatGPT models.', recovery: 'Retry' }
    const model = slug ? catalog.models.find(item => item.slug === slug) : catalog.models[0]
    if (!model) return {
      ...selected, recovery: 'Refresh models',
      notice: !slug ? 'No ChatGPT models available.' : isNew ? unavailable + ' Choose another model or refresh the list.' : unavailable,
    }
    const effort = choice.effort ?? saved.efforts?.[model.slug]
    const restored: PlanChoice = { connection: 'chatgpt', accountKey: saved.accountKey, model, effort, automatic: choice.automatic }
    if (!choice.unbound) return restored
    const account = await window.chatGPTSignIn.account()
    const label = account && 'email' in account && (account.email || account.name)
    const consent = `Link this chat to ${label || 'your current ChatGPT account'}? Your next message will share this chat’s history with that account.`
    return { ...restored, unbound: true, consent }
  } catch {
    return blocked
  }
}

export function useChatBinding(active: boolean, selection: ChatModelSelection, exchanges: Exchange[],
  chatId: string, hasDraft: boolean, initialAccountKey?: string | null, branch?: ApiChoice,
  connection?: ChatMetadata['connection'], localOnly = false, initialMode?: ChatMetadata['mode'], initialModel?: string) {
  const isNew = !localOnly && exchanges.length === 0
  const [boundAccount, setBoundAccount] = useState<string>()
  const [initialChoice] = useState<Choice>(() => {
    if (branch) return branch
    if (isOllama(connection)) return { connection: 'llama-cpp', model: '' }
    if (isLlama(connection)) return { connection, model: initialModel ?? '' }
    if (connection === 'chatgpt') {
      const last = exchanges.at(-1)
      const slug = last?.model
      return {
        connection, mode: initialMode, checking: true, accountKey: initialAccountKey ?? undefined, unbound: !initialAccountKey,
        model: slug ? { slug, displayName: modelName(slug) } : undefined, effort: last?.effort ?? undefined,
      }
    }
    if (exchanges.length) {
      for (let i = exchanges.length - 1; i >= 0; i--) {
        const model = exchanges[i].model
        if (model) return apiChoice(model)
      }
      return apiChoice('')
    }
    return newChatChoice(selection.lastSent)
  })
  const [selectedChoice, setChoice] = useState(initialChoice)
  const choice: Choice = localOnly && (selectedChoice.connection === 'openai-api' || selectedChoice.connection === 'chatgpt')
    ? { connection: 'llama-cpp', model: '' } : selectedChoice
  const { list, loadModels, lastSent } = selection
  const resetDefault = !active && isNew && !hasDraft && !branch
  const linkedAccountKey = initialAccountKey ?? boundAccount
  const planDraft = isNew || (!linkedAccountKey && connection !== 'chatgpt')

  useEffect(() => {
    if (choice.connection === 'openai-api') {
      if (resetDefault && !choice.model && !lastSent && !localStorage.getItem(connectionPreference)) {
        setChoice(newChatChoice(lastSent))
        return
      }
      if (active && !list) void loadModels()
      if (choice.model && list && !list.models.includes(choice.model)) setChoice(apiChoice(''))
      return
    }
    if (choice.connection !== 'chatgpt' || choice.binding) return
    if (!active) {
      if (!choice.checking) setChoice(resetDefault && choice.automatic
        ? newChatChoice(lastSent) : { ...choice, checking: true })
      return
    }
    if (!choice.checking) return
    let cancelled = false
    void restorePlan(choice, planDraft).then(result => {
      if (!cancelled) setChoice(result)
    })
    return () => { cancelled = true }
  }, [active, choice, list, loadModels, planDraft, lastSent, resetDefault])

  const [localRevision, refreshLocalChoice] = useReducer((value: number) => value + 1, 0)
  useEffect(() => {
    if (!active || !isLlama(choice.connection)) return
    window.addEventListener('local-model-library-changed', refreshLocalChoice)
    return () => window.removeEventListener('local-model-library-changed', refreshLocalChoice)
  }, [active, choice.connection])

  useEffect(() => {
    if (!active || !isNew || connection || branch || hasDraft || !isLlama(choice.connection)) return
    if (choice.model && (choice !== initialChoice || choice.connection !== 'llama-cpp')) return
    const uncensored = isUncensored(choice.connection)
    let cancelled = false
    void window.localModelLibrary?.list().then(result => {
      if (cancelled || !('models' in result)) return
      if (choice.model && result.models.some(item => item.id === choice.model)) return
      const model = findAskDefault(result.models, uncensored ? 'uncensored' : 'standard')
      if (model) setChoice(current => current === choice
        ? { connection: uncensored ? 'llama-cpp-uncensored' : 'llama-cpp', model: model.id } : current)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [active, isNew, connection, branch, hasDraft, choice, initialChoice, localRevision])

  const allowLlama = isLlama(connection) || (!connection && (localOnly || !exchanges.length))
  const localChoice = useLocalChoice(active, choice.connection !== 'openai-api' && choice.connection !== 'chatgpt' ? choice : undefined,
    allowLlama, localRevision)
  const plan = choice.connection === 'chatgpt' ? choice : undefined
  const codex = plan?.mode === 'codex'
  const planModel = plan?.checking || plan?.notice ? undefined : plan?.model
  const lockedCodex = (codex || initialMode === 'codex') && !isNew
  const planReady = !plan || planDraft || (!!linkedAccountKey && !plan.checking && !!(planModel || plan.recovery))
  const canSwitch = !localOnly && !lockedCodex && !isLocal(connection) && planReady

  async function choosePlan(model: ChatGPTModel, accountKey: string, effort?: string) {
    if (!canSwitch || (linkedAccountKey && accountKey !== linkedAccountKey)) return
    if (!isNew) {
      if (model.slug !== planModel?.slug) setChoice({ connection: 'chatgpt', accountKey, model, effort })
      return
    }
    const next: PlanChoice = { connection: 'chatgpt', accountKey, model, effort }
    setChoice(next)
    localStorage.setItem(connectionPreference, 'chatgpt')
    const result = await window.chatGPTModelPreference.save(accountKey, model.slug).catch(() => null)
    if (result && 'ok' in result) return
    setChoice(current => current === next
      ? { ...next, notice: 'Could not save your ChatGPT model. Select a model to try again.' }
      : current)
  }

  async function choosePlanEffort(value: string) {
    if (plan?.unbound || !plan?.accountKey || !planModel?.reasoningEfforts?.includes(value)) return
    const next = { ...plan, effort: value, effortError: undefined }
    setChoice(next)
    if (!isNew) return
    const result = await window.chatGPTModelPreference.save(plan.accountKey, planModel.slug, value).catch(() => null)
    if (result && 'ok' in result) return
    setChoice(current => current === next
      ? { ...plan, effortError: 'Could not save your ChatGPT intelligence level. Try again.' }
      : current)
  }

  const model = choice.connection === 'openai-api' && list?.models.includes(choice.model) ? choice.model : ''
  const levels = list?.reasoning_efforts[model] ?? []
  const selected = choice.connection === 'openai-api' ? choice.effort : undefined
  const effort = resolveEffort(levels, selected)
  const catalog = useCodexCatalog()
  const codexModel = catalog && catalog.preference.accountKey === plan?.accountKey
    ? catalog.models.find(item => item.slug === planModel?.slug) : undefined
  const { speeds, speed, chooseSpeed } = useSpeed(
    codex ? 'codex' : choice.connection, plan?.accountKey, planModel?.slug ?? model,
    codex ? codexModel?.speeds : plan ? planModel?.speeds : list?.speed_tiers?.[model],
  )
  const tier = speed === 'normal' ? {} : { speed }
  const request: ApiChoice | undefined = model ? { connection: 'openai-api', model, effort, ...tier } : undefined
  const selectedEffort = plan ? planEffort(plan) : request?.effort
  const planRequest: PlanRequest | undefined = localChoice && canSendLocal(localChoice) ? localChoice : !plan?.unbound && planModel && plan?.accountKey
    ? { connection: 'chatgpt', mode: plan.mode, accountKey: plan.accountKey, model: planModel.slug, effort: selectedEffort, ...tier } : undefined

  async function bindAccount() {
    const lastId = exchanges.at(-1)?.id
    if (!plan?.unbound || !plan.accountKey || !plan.consent || !lastId || plan.binding || plan.checking) return
    setChoice({ ...plan, binding: true, consent: undefined, notice: 'Linking chat…' })
    const result = await window.desktopChats.bindChatGPT(chatId, plan.accountKey, lastId).catch(() => null)
    if (result && 'accountKey' in result && result.accountKey === plan.accountKey) {
      setBoundAccount(result.accountKey)
      setChoice({ ...plan, unbound: false, consent: undefined, checking: true })
    } else {
      setChoice({ ...plan, consent: undefined, notice: 'Could not link this chat. Check AI connections and reopen the chat.' })
    }
  }

  return {
    request,
    planRequest,
    onPlanFailure(reason: ChatGPTFailureReason, notice: string) {
      setChoice(current => current.connection === 'chatgpt' && current.accountKey === plan?.accountKey
        ? { ...current, notice, recovery: reason === 'catalog-unavailable' ? 'Retry' : 'Refresh models' }
        : current)
    },
    planRecovery: plan?.recovery && !plan.checking ? {
      label: plan.recovery,
      refresh: () => setChoice({ ...plan, checking: true }),
    } : undefined,
    planTurn: !!(plan || localChoice) && !isNew,
    apiAllowed: canSwitch,
    localOnly,
    localChoice,
    refreshLocalChoice,
    allowLlama,
    onLocalModelChange: allowLlama && !lockedCodex && planReady ? (next: LocalChoice) => {
      setChoice(next)
      if (isNew) {
        localStorage.setItem(`${next.connection}.chatModel`, next.model)
        localStorage.setItem(connectionPreference, next.connection)
      }
    } : undefined,
    effort: selectedEffort,
    speeds, speed, chooseSpeed,
    planModel: isNew ? planModel : plan?.model,
    planMode: plan?.mode ?? 'chat' as const,
    planAccountKey: planRequest?.accountKey,
    linkedAccountKey,
    onBindAccount: plan?.consent && !plan.checking ? bindAccount : undefined,
    checkingConnection: !!plan?.automatic && !!plan.checking && !plan.accountKey,
    isChatGPT: !!plan,
    planNotice: localChoice?.notice ?? (plan?.checking ? undefined : plan?.notice ?? plan?.consent ?? plan?.effortError),
    onPlanModelChange: canSwitch ? choosePlan : undefined,
    onPlanCatalogChange(updated?: ChatGPTModel, error?: string) {
      if (!codex && plan && planModel) setChoice(updated ? { ...plan, model: updated }
        : { ...plan, notice: error || unavailable, recovery: error ? 'Retry' : 'Refresh models' })
    },
    onModelChange(value: string) {
      if (!canSwitch) return
      if (!list?.models.includes(value)) return
      if (isNew) localStorage.setItem(connectionPreference, 'openai-api')
      if (value !== model) setChoice(apiChoice(value))
    },
    onEffortChange(value: string) {
      if (plan) return void choosePlanEffort(value)
      if (request && levels.includes(value)) setChoice({ ...request, effort: value })
    },
  }
}
