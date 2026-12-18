import { useEffect, useState } from 'react'
import type { ChatGPTFailureReason, ChatMetadata, Exchange, OllamaConnection } from '../../bridge/chat'
import type { ChatGPTModel } from '../../bridge/models'
import { modelName } from '../../shared/modelName'
import { connectionPreference, savedEffort, type ChatModelSelection } from './useChatModel'

const unavailable = 'This ChatGPT model is currently unavailable.'

export type ApiChoice = { connection: 'openai-api'; model: string; effort?: string }
export type LocalChoice = { connection: OllamaConnection; model: string; effort?: undefined; accountKey?: undefined }
export type PlanRequest = LocalChoice | { connection: 'chatgpt'; mode?: 'chat' | 'codex'; accountKey: string; model: string; effort?: string }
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
  const levels = plan.model?.reasoningEfforts ?? []
  if (plan.effort && levels.includes(plan.effort)) return plan.effort
  const fallback = plan.model?.defaultReasoningEffort
  if (fallback && levels.includes(fallback)) return fallback
  return levels.includes('medium') ? 'medium' : levels[0]
}

function apiChoice(model: string): ApiChoice {
  return { connection: 'openai-api', model, effort: savedEffort(model) }
}

function newChatChoice(lastSent: string): Choice {
  const preference = localStorage.getItem(connectionPreference)
  if (preference === 'ollama' || preference === 'ollama-uncensored') {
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
  connection?: ChatMetadata['connection'], localOnly = false, initialMode?: ChatMetadata['mode']) {
  const isNew = !localOnly && exchanges.length === 0
  const [boundAccount, setBoundAccount] = useState<string>()
  const [selectedChoice, setChoice] = useState<Choice>(() => {
    if (branch) return branch
    if (connection === 'ollama' || connection === 'ollama-uncensored') {
      return { connection, model: exchanges.at(-1)?.model ?? '' }
    }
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
  const choice: Choice = localOnly && (selectedChoice.connection === 'openai-api' || selectedChoice.connection === 'chatgpt')
    ? { connection: 'ollama', model: '' } : selectedChoice
  const { list, loadModels, lastSent } = selection
  const resetDefault = !active && isNew && !hasDraft && !branch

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
    void restorePlan(choice, isNew).then(result => {
      if (!cancelled) setChoice(result)
    })
    return () => { cancelled = true }
  }, [active, choice, list, loadModels, isNew, lastSent, resetDefault])

  const localChoice = choice.connection === 'ollama' || choice.connection === 'ollama-uncensored' ? choice : undefined
  const plan = choice.connection === 'chatgpt' ? choice : undefined
  const codex = plan?.mode === 'codex'
  const planModel = plan?.checking || plan?.notice ? undefined : plan?.model
  const linkedAccountKey = !isNew && !plan?.unbound ? initialAccountKey ?? boundAccount ?? plan?.accountKey : undefined
  const savedConnection = connection ?? (exchanges.some(turn => !turn.connection) ? 'openai-api' : undefined)
  const lockedCodex = codex && !isNew
  const apiAllowed = !localOnly && savedConnection !== 'chatgpt' && !lockedCodex
  const planReady = !plan || isNew || (!lockedCodex && !!linkedAccountKey && !plan.checking && !!(planModel || plan.recovery))
  const canSwitch = !localOnly && savedConnection !== 'openai-api' && planReady
  const canChooseCodex = isNew && !branch && !savedConnection

  async function chooseCodex(model: ChatGPTModel, accountKey: string) {
    if (!canChooseCodex) return
    const next: PlanChoice = { connection: 'chatgpt', mode: 'codex', accountKey, model }
    setChoice(next)
    const result = await window.codexModelPreference.save(accountKey, model.slug).catch(() => null)
    if (result && 'ok' in result) return
    setChoice(current => current === next
      ? { ...next, notice: 'Could not save your Codex model. Select a model to try again.' }
      : current)
  }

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
  const effort = selected && levels.includes(selected) ? selected : levels.includes('medium') ? 'medium' : levels[0]
  const request: ApiChoice | undefined = model ? { connection: 'openai-api', model, effort } : undefined
  const selectedEffort = plan ? planEffort(plan) : request?.effort
  const planRequest: PlanRequest | undefined = localChoice?.model ? localChoice : !plan?.unbound && planModel && plan?.accountKey
    ? { connection: 'chatgpt', mode: plan.mode, accountKey: plan.accountKey, model: planModel.slug, effort: selectedEffort } : undefined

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
    apiAllowed,
    localOnly,
    localChoice,
    onLocalModelChange: planReady ? (next: LocalChoice) => {
      setChoice(next)
      if (isNew) {
        localStorage.setItem(`${next.connection}.chatModel`, next.model)
        localStorage.setItem(connectionPreference, next.connection)
      }
    } : undefined,
    effort: selectedEffort,
    planModel: isNew ? planModel : plan?.model,
    planMode: plan?.mode ?? 'chat' as const,
    onCodexModelChange: canChooseCodex ? chooseCodex : undefined,
    planAccountKey: planRequest?.accountKey,
    linkedAccountKey,
    onBindAccount: plan?.consent && !plan.checking ? bindAccount : undefined,
    checkingConnection: !!plan?.automatic && !!plan.checking && !plan.accountKey,
    isChatGPT: !!plan,
    planNotice: plan?.checking ? undefined : plan?.notice ?? plan?.consent ?? plan?.effortError,
    onPlanModelChange: canSwitch ? choosePlan : undefined,
    onPlanCatalogChange(updated?: ChatGPTModel, error?: string) {
      if (!codex && plan && planModel) setChoice(updated ? { ...plan, model: updated }
        : { ...plan, notice: error || unavailable, recovery: error ? 'Retry' : 'Refresh models' })
    },
    onModelChange(value: string) {
      if (!apiAllowed) return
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
