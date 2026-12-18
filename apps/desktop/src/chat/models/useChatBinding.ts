import { useEffect, useState } from 'react'
import type { ChatMetadata, Exchange } from '../../bridge/chat'
import type { ChatGPTModel } from '../../bridge/models'
import { modelName } from '../../shared/modelName'
import { savedEffort, type ChatModelSelection } from './useChatModel'

const connectionPreference = 'chat.connection'
const unavailable = 'ChatGPT model unavailable. Check AI connections or choose another model.'

export type ApiChoice = { connection: 'openai-api'; model: string; effort?: string }
export type PlanRequest = { accountKey: string; model: string; effort?: string }
type PlanChoice = {
  connection: 'chatgpt'
  accountKey?: string
  model?: ChatGPTModel
  effort?: string
  effortError?: string
  unbound?: boolean
  consent?: string
  binding?: boolean
  checking?: boolean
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

async function restorePlan(choice: PlanChoice, isNew: boolean): Promise<PlanChoice> {
  const notice = isNew ? unavailable : 'ChatGPT model unavailable. Check AI connections to continue this chat.'
  const blocked = { ...choice, consent: undefined, checking: false, notice }
  try {
    const saved = await window.chatGPTModelPreference.read()
    if ('error' in saved) return blocked
    if (!choice.unbound && choice.accountKey && choice.accountKey !== saved.accountKey) {
      return { ...blocked, notice: isNew
        ? 'This draft uses another ChatGPT account. Sign back in or select a model.'
        : 'This chat uses another ChatGPT account. Sign back in to continue.' }
    }
    const slug = choice.model?.slug ?? saved.model
    if (!isNew && !choice.model) return blocked
    if (!slug) return { connection: 'chatgpt', notice: 'Select a ChatGPT model.' }
    const catalog = await window.listChatGPTModels()
    if ('error' in catalog) return blocked
    const model = catalog.models.find(item => item.slug === slug)
    const effort = choice.effort ?? saved.efforts?.[slug]
    if (!model) return blocked
    const restored: PlanChoice = { connection: 'chatgpt', accountKey: saved.accountKey, model, effort }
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
  chatId: string, initialAccountKey?: string | null, branch?: ApiChoice, connection?: ChatMetadata['connection']) {
  const isNew = exchanges.length === 0
  const [choice, setChoice] = useState<ApiChoice | PlanChoice>(() => {
    if (branch) return branch
    if (connection === 'chatgpt') {
      const last = exchanges.at(-1)
      const slug = last?.model
      return {
        connection, checking: true, accountKey: initialAccountKey ?? undefined, unbound: !initialAccountKey,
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
    if (localStorage.getItem(connectionPreference) === 'chatgpt') {
      return { connection: 'chatgpt', checking: true }
    }
    return apiChoice(selection.lastSent)
  })
  const { list, loadModels } = selection

  useEffect(() => {
    if (choice.connection === 'openai-api') {
      if (active && !list) void loadModels()
      if (choice.model && list && !list.models.includes(choice.model)) setChoice(apiChoice(''))
      return
    }
    if (choice.binding) return
    if (!active) {
      if (!choice.checking) setChoice({ ...choice, checking: true })
      return
    }
    if (!choice.checking) return
    let cancelled = false
    void restorePlan(choice, isNew).then(result => {
      if (!cancelled) setChoice(result)
    })
    return () => { cancelled = true }
  }, [active, choice, list, loadModels, isNew])

  async function choosePlan(model: ChatGPTModel, accountKey: string, effort?: string) {
    if (!isNew) return
    const next: PlanChoice = { connection: 'chatgpt', accountKey, model, effort }
    setChoice(next)
    localStorage.setItem(connectionPreference, 'chatgpt')
    const result = await window.chatGPTModelPreference.save(accountKey, model.slug).catch(() => null)
    if (result && 'ok' in result) return
    setChoice(current => current === next
      ? { ...next, notice: 'Could not save your ChatGPT model. Select a model to try again.' }
      : current)
  }

  const plan = choice.connection === 'chatgpt' ? choice : undefined
  const planModel = plan?.checking || plan?.notice ? undefined : plan?.model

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
  const planRequest: PlanRequest | undefined = !plan?.unbound && planModel && plan?.accountKey
    ? { accountKey: plan.accountKey, model: planModel.slug, effort: selectedEffort } : undefined

  async function bindAccount() {
    const lastId = exchanges.at(-1)?.id
    if (!plan?.unbound || !plan.accountKey || !plan.consent || !lastId || plan.binding || plan.checking) return
    setChoice({ ...plan, binding: true, consent: undefined, notice: 'Linking chat…' })
    const result = await window.desktopChats.bindChatGPT(chatId, plan.accountKey, lastId).catch(() => null)
    if (result && 'accountKey' in result && result.accountKey === plan.accountKey) {
      setChoice({ ...plan, unbound: false, consent: undefined, checking: true })
    } else {
      setChoice({ ...plan, consent: undefined, notice: 'Could not link this chat. Check AI connections and reopen the chat.' })
    }
  }

  return {
    request,
    planRequest,
    planTurn: !!plan && !isNew,
    effort: selectedEffort,
    planModel: isNew ? planModel : plan?.model,
    planAccountKey: planRequest?.accountKey,
    onBindAccount: plan?.consent && !plan.checking ? bindAccount : undefined,
    planNotice: plan?.checking ? 'Checking ChatGPT model…' : plan?.notice ?? plan?.consent ?? plan?.effortError,
    onPlanModelChange: isNew ? choosePlan : undefined,
    onPlanCatalogChange(updated?: ChatGPTModel) {
      if (plan && planModel) setChoice(updated ? { ...plan, model: updated } : { ...plan, notice: unavailable })
    },
    onModelChange(value: string) {
      if (plan && !isNew) return
      if (!list?.models.includes(value)) return
      if (isNew) localStorage.removeItem(connectionPreference)
      if (value !== model) setChoice(apiChoice(value))
    },
    onEffortChange(value: string) {
      if (plan) return void choosePlanEffort(value)
      if (request && levels.includes(value)) setChoice({ ...request, effort: value })
    },
  }
}
