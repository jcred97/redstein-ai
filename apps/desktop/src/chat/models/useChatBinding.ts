import { useEffect, useState } from 'react'
import type { Exchange } from '../../bridge/chat'
import type { ChatGPTModel } from '../../bridge/models'
import { savedEffort, type ChatModelSelection } from './useChatModel'

const connectionPreference = 'chat.connection'
const unavailable = 'ChatGPT model unavailable. Check AI connections or choose another model.'

export type ApiChoice = { connection: 'openai-api'; model: string; effort?: string }
type PlanChoice = {
  connection: 'chatgpt'
  accountKey?: string
  model?: ChatGPTModel
  checking?: boolean
  notice?: string
}

function apiChoice(model: string): ApiChoice {
  return { connection: 'openai-api', model, effort: savedEffort(model) }
}

async function restorePlan(choice: PlanChoice): Promise<PlanChoice> {
  const blocked = { ...choice, checking: false, notice: unavailable }
  try {
    const saved = await window.chatGPTModelPreference.read()
    if ('error' in saved) return blocked
    if (choice.accountKey && choice.accountKey !== saved.accountKey) {
      return { ...blocked, notice: 'This draft uses another ChatGPT account. Sign back in or select a model.' }
    }
    const slug = choice.model?.slug ?? saved.model
    if (!slug) return { connection: 'chatgpt', notice: 'Select a ChatGPT model.' }
    const catalog = await window.listChatGPTModels()
    if ('error' in catalog) return blocked
    const model = catalog.models.find(item => item.slug === slug)
    return model ? { connection: 'chatgpt', accountKey: saved.accountKey, model } : blocked
  } catch {
    return blocked
  }
}

export function useChatBinding(active: boolean, selection: ChatModelSelection, initial: Exchange[], isNew: boolean,
  branch?: ApiChoice) {
  const [choice, setChoice] = useState<ApiChoice | PlanChoice>(() => {
    if (branch) return branch
    if (initial.length) {
      for (let i = initial.length - 1; i >= 0; i--) {
        const model = initial[i].model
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
    if (!active) {
      if (!choice.checking) setChoice({ ...choice, checking: true })
      return
    }
    if (!choice.checking) return
    let cancelled = false
    void restorePlan(choice).then(result => {
      if (!cancelled) setChoice(result)
    })
    return () => { cancelled = true }
  }, [active, choice, list, loadModels])

  async function choosePlan(model: ChatGPTModel, accountKey: string) {
    if (!isNew) return
    const next: PlanChoice = { connection: 'chatgpt', accountKey, model }
    setChoice(next)
    localStorage.setItem(connectionPreference, 'chatgpt')
    const result = await window.chatGPTModelPreference.save(accountKey, model.slug).catch(() => null)
    if (result && 'ok' in result) return
    setChoice(current => current === next
      ? { ...next, notice: 'Could not save your ChatGPT model. Select a model to try again.' }
      : current)
  }

  const plan = choice.connection === 'chatgpt' ? choice : undefined
  const model = choice.connection === 'openai-api' && list?.models.includes(choice.model) ? choice.model : ''
  const levels = list?.reasoning_efforts[model] ?? []
  const selected = choice.connection === 'openai-api' ? choice.effort : undefined
  const effort = selected && levels.includes(selected) ? selected : levels.includes('medium') ? 'medium' : levels[0]
  const request: ApiChoice | undefined = model ? { connection: 'openai-api', model, effort } : undefined

  return {
    request,
    planModel: plan?.checking || plan?.notice ? undefined : plan?.model,
    planAccountKey: plan?.accountKey,
    planNotice: plan?.checking ? 'Checking ChatGPT model…' : plan?.notice,
    onPlanModelChange: isNew ? choosePlan : undefined,
    onPlanUnavailable: () => {
      if (plan && !plan.notice && !plan.checking) setChoice({ ...plan, notice: unavailable })
    },
    onModelChange(value: string) {
      if (!list?.models.includes(value)) return
      if (isNew) localStorage.removeItem(connectionPreference)
      if (value !== model) setChoice(apiChoice(value))
    },
    onEffortChange(value: string) {
      if (request && levels.includes(value)) setChoice({ ...request, effort: value })
    },
  }
}
