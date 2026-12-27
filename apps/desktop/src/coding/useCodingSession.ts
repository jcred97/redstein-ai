import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import type { ChatSummary, ReplyStatistics } from '../bridge/chat'
import { modelName } from '../shared/modelName'
import { chatGPTTitle } from '../chat/session/chatGPTTitle'
import type { CodingChat, CodingStatus } from './useCodingHistory'
import type { RepositoryContext, ReviewedFile } from '../bridge/projects'
import type { DraftFile } from './useCodingDraftFiles'
import type { LocalChoice } from '../chat/models/useChatBinding'
import { canSendLocal, isLlama, isOllama } from '../chat/models/localConnections'
import { useLocalPreparation } from '../chat/session/useLocalPreparation'
import { useLocalChoice, useLocalRevision } from '../chat/models/useLocalChatModels'
import type { ChatGPTModel } from '../bridge/models'
import { useChatSession } from '../chat/session/useChatSession'
import { resolveEffort, savedEffort, saveEffort } from '../chat/models/useChatModel'
import { useCodexCatalog, useRememberCodexModel } from '../chat/models/useCodexModels'
import { useCodingApiModels } from '../chat/models/useCodingApiModels'
import { useSpeed } from '../chat/models/useSpeed'

type CodingChoice =
  | { connection: 'chatgpt'; model: ChatGPTModel; accountKey: string; effort?: string; effortError?: string }
  | { connection: 'openai-api'; model: string; effort?: string }
  | LocalChoice

export function useCodingSession(
  chat: CodingChat, active: boolean, projectId: string | undefined,
  onSaved: (summary: ChatSummary, turnId: string, statistics?: ReplyStatistics) => void,
  updateStatus: (id: string, status: CodingStatus | null) => void,
  files: DraftFile[], clearFiles: () => void,
) {
  const fileCount = files.length
  const { id: chatId, saved } = chat
  const catalog = useCodexCatalog()
  const remember = useRememberCodexModel()
  const api = useCodingApiModels()
  const [choice, setChoice] = useState<CodingChoice | undefined>(() => {
    if (!saved || isOllama(saved.connection)) return
    const effort = saved.exchanges.at(-1)?.effort ?? undefined
    if (saved.connection === 'chatgpt') {
      return { connection: saved.connection, model: { slug: saved.model, displayName: modelName(saved.model) },
        accountKey: saved.accountKey, effort }
    }
    if (saved.connection === 'openai-api') {
      return { connection: saved.connection, model: saved.model, effort: effort ?? savedEffort(saved.model) }
    }
    return { connection: saved.connection, model: saved.model }
  })
  const session = useChatSession({
    chatId, initialExchanges: saved?.exchanges ?? [],
    initialLocalOnly: saved?.localOnly, initialConnection: saved?.connection, initialAccountKey: saved?.accountKey,
    async saveTurn(turn) {
      const local = isLlama(turn.connection)
      const api = turn.connection === 'openai-api' && !turn.accountKey
      const plan = turn.connection === 'chatgpt' && !!turn.accountKey
      if (!projectId || (!local && (turn.mode !== 'codex' || (!api && !plan)))) {
        throw new Error('Missing Coding project or account.')
      }
      const result = await window.desktopChats.save(
        chatId, turn.id, turn.question, turn.reply, turn.model, undefined, projectId,
        local ? { workspace: 'coding', connection: turn.connection, previousTurnId: turn.previousTurnId }
          : { workspace: 'coding', connection: turn.connection, mode: 'codex', previousTurnId: turn.previousTurnId,
            ...(turn.effort && { effort: turn.effort }),
            ...(plan && { accountKey: turn.accountKey }) }
      )
      if ('error' in result) throw new Error(result.error)
      if (fileCount) clearFiles()
      onSaved({ id: chatId, projectId, title: result.title, updatedAt: result.updatedAt,
        ...(local ? { provider: 'llama.cpp', connection: turn.connection,
          mode: 'chat', model: turn.model, localOnly: true }
          : { provider: 'openai', connection: turn.connection, mode: 'codex' }) }, turn.id, turn.statistics)
      return result
    },
  })
  const lockedConnection = session.connection
  const localOnly = session.localOnly || isLlama(lockedConnection)
  const bound = !!lockedConnection || localOnly
  const selected = choice?.connection !== 'chatgpt' && choice?.connection !== 'openai-api' ? choice : undefined
  const [revision, refreshLocalChoice] = useLocalRevision(active && !!selected)
  const localChoice = useLocalChoice(active, selected, true, revision)
  const preparation = useLocalPreparation(
    active && !!projectId, chatId, session.question, session.exchanges, localChoice, localOnly, projectId, files,
  )
  const loadingModel = preparation.phase === 'loading'
  const busy = preparation.phase !== 'idle' || !!session.pending || session.historyBusy || !!session.retrySave
  const [verified, setVerified] = useState<boolean>()
  const accountKey = session.accountKey
  useEffect(() => {
    setVerified(undefined)
    if (!active || !bound || !accountKey) return
    let cancelled = false
    window.codexModelPreference.read().then(result => {
      if (!cancelled) setVerified('accountKey' in result && result.accountKey === accountKey)
    }).catch(() => { if (!cancelled) setVerified(false) })
    return () => { cancelled = true }
  }, [active, bound, accountKey])
  const [available, setAvailable] = useState(false)
  useLayoutEffect(() => {
    if (!active) setAvailable(false)
  }, [active])

  const onCatalog = useCallback((owner: string, preference: string | null, models: ChatGPTModel[]) => {
    if (bound || busy || !active || (choice && choice.connection !== 'chatgpt')) return
    const slug = choice ? choice.model.slug : preference
    const match = (!choice || choice.accountKey === owner) && models.find(item => item.slug === slug)
    setAvailable(!!match)
    if (match && (!choice || choice.model.displayName !== match.displayName)) {
      setChoice({ connection: 'chatgpt', accountKey: owner, model: match,
        effort: choice ? choice.effort : catalog?.preference.efforts?.[match.slug] })
    }
  }, [active, bound, busy, choice, catalog])

  const model = choice?.connection === 'chatgpt' && (bound || available) ? choice.model : undefined
  const apiModel = choice?.connection === 'openai-api' ? choice.model : undefined
  const planModel = choice?.connection === 'chatgpt' && catalog?.preference.accountKey === choice.accountKey
    ? catalog.models.find(item => item.slug === model?.slug) : undefined
  const levels = apiModel ? api.list?.reasoning_efforts?.[apiModel] ?? [] : planModel?.reasoningEfforts ?? []
  const effort = resolveEffort(levels, choice?.effort,
    planModel?.defaultReasoningEffort)
  const { speeds, speed, chooseSpeed } = useSpeed(
    apiModel ? 'openai-api' : planModel ? 'codex' : undefined,
    choice?.connection === 'chatgpt' ? choice.accountKey : undefined,
    apiModel ?? planModel?.slug,
    apiModel ? api.list?.speed_tiers?.[apiModel] : planModel?.speeds,
  )
  const ready = localChoice
    ? (!lockedConnection || isLlama(lockedConnection)) && canSendLocal(localChoice)
    : !localOnly && (!lockedConnection || choice?.connection === lockedConnection)
      && (!!apiModel || (!!model && (!bound || verified === true)))
  const canSend = fileCount <= 10 && !busy && ready && !!projectId && !!session.question.trim()

  const draft = chatGPTTitle(session.question) || (fileCount ? `${fileCount} attached ${fileCount === 1 ? 'file' : 'files'}` : '')
  const temporary = !bound && session.exchanges.length ? chatGPTTitle(session.exchanges[0].question) : ''
  const stopped = session.exchanges.some(turn => turn.activity?.at(-1)?.stage === 'stopped')
  useLayoutEffect(() => {
    updateStatus(chatId, busy || draft || stopped
      ? { projectId: chat.projectId, busy, draft, temporary }
      : null)
  }, [chatId, chat.projectId, busy, bound, draft, temporary, stopped, updateStatus])

  async function chooseEffort(value: string) {
    if (busy || !levels.includes(value) || !choice) return
    if (choice.connection === 'openai-api') {
      setChoice({ ...choice, effort: value })
      return
    }
    if (choice.connection !== 'chatgpt') return
    const next = { ...choice, effort: value, effortError: undefined }
    setChoice(next)
    if (bound) return
    const { accountKey, model } = choice
    const result = await window.codexModelPreference.save(accountKey, model.slug, value).catch(() => null)
    if (result && 'ok' in result) remember(accountKey, model.slug, value)
    else setChoice(current => current === next
      ? { ...choice, effortError: 'Could not save your Codex intelligence level. Try again.' } : current)
  }

  function send(context: RepositoryContext = {}, discovered?: ReviewedFile[]) {
    if (!canSend || !choice || !projectId) return
    const { accessId, contextFiles } = context
    if (accessId !== undefined) {
      if (isLlama(choice.connection) || !accessId.trim() || fileCount || discovered || contextFiles) return
    } else if (discovered) {
      if (!contextFiles?.length || contextFiles.length > 10 || contextFiles.some(file =>
        !discovered.includes(file) && !files.some(item => item.source === file.source && item.path === file.path))) return
    } else if ((contextFiles?.length ?? 0) !== fileCount || files.some((file, index) =>
      file.source !== contextFiles?.[index].source || file.path !== contextFiles[index].path)) return
    const tier = speed === 'normal' ? {} : { speed }
    if (choice.connection === 'openai-api') {
      if (effort) saveEffort(choice.model, effort)
      void session.sendPlan({ ...choice, effort, ...tier, projectId, mode: 'codex', ...context })
      return
    }
    if (choice.connection !== 'chatgpt') {
      if (localChoice) void preparation.prepare(localChoice, () => {
        void session.sendPlan({ ...choice, projectId, ...context })
      }, refreshLocalChoice)
      return
    }
    void session.sendPlan({
      connection: 'chatgpt', mode: 'codex', projectId, ...context,
      model: choice.model.slug, accountKey: choice.accountKey, effort, ...tier,
    })
  }

  return {
    question: session.question, changeQuestion: session.changeQuestion, exchanges: session.exchanges,
    pending: session.pending, historyBusy: session.historyBusy,
    loadingModel, stop: loadingModel ? preparation.cancel : session.stop, retrySave: session.retrySave,
    failedActivity: session.failedActivity,
    error: preparation.error || session.error || (verified === false ? 'Sign in with the original ChatGPT account to continue.'
      : choice?.connection === 'chatgpt' && choice.effortError),
    levels, effort, chooseEffort, speeds, speed, chooseSpeed,
    busy, bound, canSend, send, model, apiModel, localChoice, localOnly, onCatalog,
    chatId, lockedConnection, accountKey,
    explorationAccount: choice?.connection === 'chatgpt' ? choice.accountKey : undefined,
    chooseApi(model: string) {
      if (busy || localOnly || (lockedConnection && lockedConnection !== 'openai-api')) return
      setChoice({ connection: 'openai-api', model, effort: savedEffort(model) })
    },
    choose(model: ChatGPTModel, owner: string) {
      if (busy || localOnly || (lockedConnection && (lockedConnection !== 'chatgpt' || owner !== accountKey))) return
      setChoice({ connection: 'chatgpt', model, accountKey: owner, effort: catalog?.preference.efforts?.[model.slug] })
      setAvailable(true)
    },
    chooseLocal(next: LocalChoice) {
      if (!busy && (!lockedConnection || isLlama(lockedConnection))) setChoice(next)
    },
  }
}
