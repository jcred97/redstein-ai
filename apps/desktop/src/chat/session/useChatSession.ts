import { useEffect, useRef, useState } from 'react'
import type { Attachment, ChatGPTImage, DraftAttachment, LocalAttachment } from '../../bridge/attachments'
import type { Destination } from '../attachments/attachmentFiles'
import { chatGPTImagePayload } from '../attachments/images/chatGPTImages'
import { imageModes } from '../attachments/images/imageModes'
import { localPayload } from '../attachments/localPayload'
import type { RepositoryContext } from '../../bridge/projects'
import type { ActivityEvent, ChatGPTFailureReason, ChatMetadata, ChatSaveOptions, Exchange, LocalImageRequest, MessageTimes, LocalUsage, ReplyStatistics, ReplyUsage } from '../../bridge/chat'
import type { ApiChoice, PlanRequest } from '../models/useChatBinding'
import type { CompletedTurn, SavedTurn } from './saveDesktopTurn'
import { composePrompt, savedDocumentDraft } from './canvasIntent'
import { isLlama, isLocal, isOllama, isUncensored } from '../models/localConnections'
import { motionEnabled } from '../../shared/hooks/useMotionPreference'
import { CHARACTER_DELAY_MS } from '../../shared/motion'

const MAX_DISPLAY_LAG_MS = 120
export const attachmentPrompt = 'Attached files'

type DraftFiles = { destination: Destination; files: DraftAttachment[]; accountKey?: string }
type IncomingReply = {
  activity: ActivityEvent[]
  apiRequest?: 'text' | 'image'
  cancellationNotice?: string
  draft: string
  savedQuestion?: Exchange
  draftFiles?: DraftFiles
  lockingLocal?: boolean
  reading?: AbortController
  id: string
  text: string
  shown: number
  startedAt: number
  firstTokenMs?: number
}

type SessionRequest = (PlanRequest | (ApiChoice & { mode: 'codex'; projectId: string; accountKey?: never })) & RepositoryContext

type CompletedReply = { reply: string; replyImage?: boolean } & ReplyUsage & LocalUsage
type DocumentHandler = (markdown: string) => void

async function askPlan(id: string, request: SessionRequest, input: Partial<LocalImageRequest> & {
  chatId: string; prompt: string; model: string; previousTurnId?: string
}, files: { localFiles?: LocalAttachment[]; chatGPTImages?: ChatGPTImage[] }): Promise<CompletedReply | { error: string; reason?: ChatGPTFailureReason }> {
  const context: RepositoryContext = !request.projectId ? {}
    : request.accessId ? { accessId: request.accessId }
    : request.contextFiles?.length ? { contextFiles: request.contextFiles } : {}
  if (request.connection !== 'chatgpt' && request.connection !== 'openai-api') {
    const local = request.projectId
      ? { ...input, ...context, workspace: 'coding' as const, projectId: request.projectId }
      : files.localFiles ? { ...input, localFiles: files.localFiles } : input
    if (request.accessId) return { error: 'Review files before sending to llama.cpp.' }
    return window.askLlama(id, { ...local, connection: request.connection })
      .catch(() => ({ error: 'Could not reach llama.cpp. Check the loaded model in Local settings.' }))
  }
  const turn = { ...input, ...(request.effort && { effort: request.effort }), ...(request.speed && { speed: request.speed }) }
  if (request.mode !== 'codex') {
    return window.askChatGPT(id, { ...turn, accountKey: request.accountKey, effort: request.effort,
      ...(files.chatGPTImages && { chatGPTImages: files.chatGPTImages }) })
      .catch(() => ({ error: 'ChatGPT could not complete the reply. Try again.' }))
  }
  const errors = {
    'speed-unavailable': 'OpenAI rejected this speed. Choose another speed or model and try again.',
    'api-unavailable': 'Check your OpenAI API key and model access in AI connections.',
    unauthorized: 'Check your ChatGPT sign-in and plan access in AI connections.',
    unverified: 'Codex requires the verified CLI bundled with Redstein.',
    missing: 'Codex CLI was not found. Check AI connections.',
    busy: 'Codex is busy. Try again shortly.',
    timeout: 'Codex timed out before completing the reply.',
    interrupted: 'Codex stopped unexpectedly. Your draft is ready to edit or send again.',
    invalid: 'Could not complete this Codex request. Try a new chat.',
    blocked: request.accessId
      ? 'Codex could not complete repository exploration. Open Explore and choose Review files to continue.'
      : 'Codex can only answer in text. File access and commands are disabled.',
    'context-limit': request.contextFiles?.length
      ? 'This request is too long for Codex. Remove files, shorten your message or start a new chat.'
      : 'This conversation is too long for Codex. Start a new chat to continue.',
    'project-required': 'Choose an available Coding project before sending.',
    conflict: 'This Codex chat has changed. Reopen it before sending another message.',
    failed: 'Codex could not complete the reply. Try again.',
  }
  try {
    const result = await window.sendCodexMessage(id, request.connection === 'openai-api'
      ? { ...turn, ...context, connection: request.connection, workspace: 'coding', projectId: request.projectId }
      : { ...turn, ...context, accountKey: request.accountKey,
        ...(request.projectId && { workspace: 'coding', projectId: request.projectId }) })
    if (result.status === 'context-error') return { error: result.error }
    if (result.status !== 'success') return { error: errors[result.status] }
    return { reply: result.text, outputTokens: result.outputTokens, reportedSpeed: result.reportedSpeed }
  } catch {
    return { error: errors.failed }
  }
}

type ChatSessionOptions = {
  chatId: string
  initialExchanges: Exchange[]
  initialConnection?: ChatMetadata['connection']
  initialAccountKey?: string | null
  initialLocalOnly?: boolean
  saveTurn: (turn: SavedTurn) => Promise<MessageTimes>
  onCompletedReply?: (turn: CompletedTurn) => void
}

export function useChatSession({ chatId, initialExchanges, saveTurn, onCompletedReply,
  initialConnection, initialAccountKey, initialLocalOnly }: ChatSessionOptions) {
  const [connection, setConnection] = useState(initialConnection)
  const [accountKey, setAccountKey] = useState(initialAccountKey)
  const [localOnly, setLocalOnly] = useState(() => !!initialLocalOnly || isUncensored(initialConnection)
    || initialExchanges.some(turn => isUncensored(turn.connection)))
  const [historyBusy, setHistoryBusy] = useState(false)
  const [question, setQuestion] = useState('')
  const [draftFiles, setDraftFiles] = useState<DraftFiles>()
  const [pending, setPending] = useState('')
  const [error, setError] = useState('')
  const [failedActivity, setFailedActivity] = useState<ActivityEvent[]>()
  const [usageLimit, setUsageLimit] = useState(false)
  const lastSavedId = useRef(initialExchanges.at(-1)?.id)
  const [exchanges, setExchanges] = useState(initialExchanges)
  const [unsavedTurn, setUnsavedTurn] = useState<{ turn: CompletedTurn; onDocument?: DocumentHandler } | null>(null)
  const incoming = useRef<IncomingReply | null>(null)
  useEffect(() => () => incoming.current?.reading?.abort(), [])
  const retryTurn = useRef<Exchange | null>(null)
  const hasUnsavedReply = useRef(false)

  useEffect(() => {
    function guard(event: BeforeUnloadEvent) {
      if (!hasUnsavedReply.current) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [])

  async function saveReply(turn: CompletedTurn, onDocument?: DocumentHandler) {
    function recordSave(stage: 'saving' | 'saved' | 'save-failed') {
      if (turn.workspace !== 'coding') return
      const event = { stage, at: Date.now() }
      setExchanges(previous => previous.map(item => item.id === turn.id
        ? { ...item, activity: [...(item.activity ?? []), event] } : item))
    }
    hasUnsavedReply.current = true
    setHistoryBusy(true)
    recordSave('saving')
    try {
      const { questionAt, replyAt } = await saveTurn(turn)
      lastSavedId.current = turn.id
      setConnection(turn.connection)
      if (turn.accountKey) setAccountKey(turn.accountKey)
      hasUnsavedReply.current = false
      if (questionAt || replyAt || turn.replyImage || turn.attachments) setExchanges(previous => previous.map(item =>
        item.id === turn.id ? { ...item, ...(turn.replyImage && { replyImage: true }),
          ...(turn.attachments && { attachments: turn.attachments, localFiles: undefined }),
          questionAt: questionAt ?? item.questionAt, replyAt: replyAt ?? item.replyAt } : item
      ))
      setUnsavedTurn(null)
      recordSave('saved')
    } catch (failure) {
      recordSave('save-failed')
      setUnsavedTurn({ turn, onDocument })
      setError(failure instanceof Error ? failure.message : 'Could not save the reply.')
      return
    } finally {
      setHistoryBusy(false)
    }
    if (onDocument) onDocument(turn.reply)
    else onCompletedReply?.(turn)
  }

  function showReply(id: string, text: string) {
    setExchanges(previous => previous.map(exchange =>
      exchange.id === id ? { ...exchange, reply: text } : exchange
    ))
  }

  function updateActivity(reply: IncomingReply, stage: ActivityEvent['stage'], statistics?: ReplyStatistics) {
    if (reply.activity.at(-1)?.stage === stage) return
    const activity = [...reply.activity, { stage, at: Date.now() }]
    reply.activity = activity
    setExchanges(previous => previous.map(exchange => exchange.id === reply.id
      ? { ...exchange, activity, ...(statistics && { statistics }) } : exchange))
  }

  useEffect(() => window.onRedsteinUpdate((requestId, update) => {
    const reply = incoming.current
    if (reply?.id !== requestId) return
    if ('delta' in update) {
      if (!reply.text && update.delta) {
        reply.firstTokenMs = performance.now() - reply.startedAt
        updateActivity(reply, 'writing')
      }
      reply.text += update.delta
    } else updateActivity(reply, update.status)
  }), [])

  useEffect(() => {
    if (!pending) return
    const timer = window.setInterval(() => {
      const reply = incoming.current
      if (!reply || reply.id !== pending) return
      const next = reply.text.codePointAt(reply.shown)
      if (next !== undefined) {
        const queuedMs = (reply.text.length - reply.shown) * CHARACTER_DELAY_MS
        reply.shown = queuedMs >= MAX_DISPLAY_LAG_MS || !motionEnabled()
          ? reply.text.length
          : reply.shown + String.fromCodePoint(next).length
        showReply(pending, reply.text.slice(0, reply.shown))
      }
    }, CHARACTER_DELAY_MS)
    return () => window.clearInterval(timer)
  }, [pending])

  function savedRetryForDraft(document = false) {
    const latest = exchanges.at(-1)
    if (latest && latest.id === retryTurn.current?.id && latest.question === composePrompt(question, document)) return latest
  }

  function beginReply(requestId: string, submitted: string, model: string, connection: ChatSaveOptions['connection'],
    saved?: Exchange, attachmentOnly = false) {
    retryTurn.current = null
    const reply: IncomingReply = {
      activity: [{ stage: 'started', at: Date.now() }],
      id: requestId, draft: question,
      text: '', shown: 0, startedAt: performance.now(),
    }
    setPending(requestId)
    const exchange: Exchange = {
      id: requestId, question: submitted, reply: '', model, connection,
      attachments: saved?.attachments,
      ...(attachmentOnly && { attachmentOnly }),
      activity: reply.activity,
    }
    if (draftFiles && (draftFiles.destination === 'local' || draftFiles.destination === 'chatgpt')) {
      exchange.localFiles = draftFiles.files.filter(file => !('selection' in file)).map(file => ({
        name: file.name, mime: file.mime, size: file.size,
        ...('image' in file && { image: file.image, textOnly: file.printedText !== undefined }),
      }))
    }
    if (isLlama(connection) && draftFiles?.destination === 'local') {
      exchange.localSheets = draftFiles.files.flatMap(file => 'selection' in file
        ? [{ name: file.name, sheet: file.selection.sheet, range: file.selection.range, total: file.preview.total }]
        : [])
    }
    setExchanges(previous => saved
      ? previous.map(item => item.id === requestId ? { ...exchange, questionAt: item.questionAt } : item)
      : [...previous, exchange])
    setFailedActivity(undefined)
    setError('')
    setUsageLimit(false)
    return reply
  }

  function finishReply(reply: IncomingReply, request: PlanRequest | ApiChoice, result: CompletedReply) {
    const measurements = {
      outputTokens: result.outputTokens,
      firstTokenMs: reply.firstTokenMs,
      totalMs: performance.now() - reply.startedAt,
    }
    const statistics: ReplyStatistics = request.connection === 'chatgpt' || request.connection === 'openai-api'
      ? { ...measurements, requestedSpeed: request.speed ?? 'normal', reportedSpeed: result.reportedSpeed }
      : { ...measurements, generationNs: result.generationNs }
    incoming.current = null
    setPending('')
    showReply(reply.id, result.reply)
    updateActivity(reply, 'received', statistics)
    return statistics
  }

  function restoreDraft(reply: IncomingReply) {
    incoming.current = null
    setPending('')
    const saved = reply.savedQuestion
    if (saved) {
      setExchanges(previous => previous.map(item => item.id === reply.id ? saved : item))
      retryTurn.current = saved.attachments?.length ? null : saved
      setQuestion(current => current || reply.draft)
    } else {
      setExchanges(previous => previous.filter(item => item.id !== reply.id))
      if (reply.draftFiles) setDraftFiles(reply.draftFiles)
      setQuestion(current => current ? `${reply.draft}\n\n${current}` : reply.draft)
    }
  }

  useEffect(() => window.onOpenAIKeyChanging?.(operation => {
    const reply = incoming.current
    if (!reply?.apiRequest || reply.cancellationNotice) return
    const reason = operation === 'disconnect' ? 'OpenAI API disconnect requested.' : 'OpenAI API key change requested.'
    const warning = reply.apiRequest === 'image' ? ' The image request may still be billed.' : ''
    reply.cancellationNotice = reason + ' Your draft was restored.' + warning
    if (reply.apiRequest === 'text' && !reply.savedQuestion) return
    restoreDraft(reply)
    setError(reply.cancellationNotice)
    void stopRequest(reply.id)
  }), [])

  async function sendPlan(request: SessionRequest, onFailure?: (reason: ChatGPTFailureReason, notice: string) => void,
    onDocument?: DocumentHandler, image?: LocalImageRequest) {
    if (isOllama(connection)) return
    const attachmentOnly = !!draftFiles?.files.length && !question.trim()
    const prompt = attachmentOnly ? attachmentPrompt : composePrompt(question, !!onDocument)
    if (!prompt || incoming.current || historyBusy || unsavedTurn) return
    const target = request.connection
    if (localOnly && !isLlama(target)) return
    if (connection && isLlama(connection) !== isLlama(target)) return
    if (draftFiles) {
      if (request.projectId || image) return
      const direct = target === 'chatgpt' && request.mode !== 'codex' && !!request.accountKey
      if (draftFiles.destination === 'chatgpt') {
        if (!direct || request.accountKey !== draftFiles.accountKey) return
      } else if (draftFiles.destination !== 'local' || !isLlama(target)) return
    }
    const files = draftFiles?.files
    const { requireVision, needsReview } = imageModes(files)
    if (needsReview || (requireVision && !('visionSupported' in request && request.visionSupported))) return
    const reply = beginReply(crypto.randomUUID(), prompt, request.model, target, undefined, attachmentOnly)
    if (draftFiles) {
      reply.draftFiles = draftFiles
      setDraftFiles(undefined)
    }
    function restoreFailedDraft() {
      restoreDraft(reply)
      if (request.projectId) setFailedActivity([...reply.activity, { stage: 'failed', at: Date.now() }])
    }
    incoming.current = reply
    setQuestion('')
    const previousTurnId = lastSavedId.current
    let localFiles: LocalAttachment[] | undefined
    let chatGPTImages: ChatGPTImage[] | undefined
    if (files) {
      reply.reading = new AbortController()
      try {
        if (draftFiles?.destination === 'chatgpt') chatGPTImages = await chatGPTImagePayload(files, reply.reading.signal)
        else localFiles = await localPayload(files, reply.reading.signal)
        if (incoming.current !== reply || reply.reading.signal.aborted) return
      } catch {
        if (incoming.current !== reply || reply.reading.signal.aborted) return
        restoreFailedDraft()
        setError('Could not read the prepared image. Remove it and attach it again.')
        return
      } finally {
        reply.reading = undefined
      }
    }
    if (isLlama(target) && !localOnly) {
      reply.lockingLocal = true
      setHistoryBusy(true)
      const lock = await (request.projectId
        ? window.desktopChats.lockLocal(chatId, previousTurnId, {
          workspace: 'coding', projectId: request.projectId, connection: target,
        })
        : window.desktopChats.lockLocal(chatId, previousTurnId)).catch(() => null)
      reply.lockingLocal = false
      setHistoryBusy(false)
      if (!lock || !('localOnly' in lock) || !lock.localOnly) {
        if (incoming.current === reply) restoreFailedDraft()
        setError(lock && 'error' in lock ? lock.error : 'Could not make this chat local only. Try again.')
        return
      }
      setLocalOnly(true)
      if (incoming.current !== reply) return
    }
    if (image) updateActivity(reply, 'creatingImage')
    const input = { model: request.model, prompt, chatId, previousTurnId, ...image }
    const result = await askPlan(reply.id, request, input, { localFiles, chatGPTImages })
    if (incoming.current !== reply) return
    if ('error' in result) {
      restoreFailedDraft()
      const reason = result.reason
      if (onFailure && reason && reason !== 'usage-limit') {
        onFailure(reason, result.error)
        return
      }
      setUsageLimit(reason === 'usage-limit')
      setError(result.error)
      return
    }
    const statistics = finishReply(reply, request, result)
    void saveReply({
      ...(request.projectId && { workspace: 'coding' as const }),
      ...(chatGPTImages && { attachments: chatGPTImages.map(({ name, mime, size }) => ({ name, mime, size })) }),
      ...('mode' in request && request.mode === 'codex' && { mode: request.mode }),
      chatId, id: reply.id, question: prompt, reply: result.reply, stage: 'completed', statistics, ...(result.replyImage && { replyImage: true }),
      connection: target, accountKey: request.accountKey, previousTurnId, model: request.model, effort: request.effort,
    }, onDocument)
  }

  async function sendAPIImage(request: ApiChoice, onSent: () => void) {
    const prompt = question.trim()
    if (!prompt || request.connection !== 'openai-api' || !request.model || incoming.current || historyBusy || unsavedTurn || accountKey ||
        draftFiles || localOnly || (connection && connection !== 'openai-api')) return
    const previousTurnId = lastSavedId.current
    const reply = beginReply(crypto.randomUUID(), prompt, request.model, 'openai-api')
    reply.apiRequest = 'image'
    incoming.current = reply
    setQuestion('')
    updateActivity(reply, 'creatingImage')
    const result = await window.generateOpenAIImage(reply.id, {
      chatId, prompt, model: request.model, previousTurnId,
    }).catch(() => ({ error: 'The image request was interrupted. Check your usage before trying again.' }))
    if (incoming.current !== reply) return
    if ('error' in result) {
      restoreDraft(reply)
      setError(result.error)
      return
    }
    onSent()
    finishReply(reply, request, result)
    void saveReply({
      chatId, id: reply.id, question: prompt, model: request.model, previousTurnId,
      connection: 'openai-api', stage: 'completed', reply: result.reply, replyImage: true,
    })
  }

  async function send(request: ApiChoice, onSent: () => void, saved?: Exchange, files?: Attachment[],
    linkedAccount = accountKey ?? undefined, onDocument?: DocumentHandler) {
    if ((draftFiles && draftFiles.destination !== 'api') || localOnly || isLocal(connection) || request.connection !== 'openai-api') return
    const { model, effort } = request
    const prompt = composePrompt(question, !!onDocument)
    const attachmentOnly = saved ? !!saved.attachmentOnly : !!files?.length && !prompt
    const submitted = saved?.question ?? (attachmentOnly ? attachmentPrompt : prompt)
    if (!submitted || incoming.current || historyBusy || unsavedTurn || !model) return
    const preserveDraft = !!saved && (!!draftFiles || (!!prompt && prompt !== submitted))
    const failed = retryTurn.current
    const retry = !files && failed?.question === submitted && failed.model === model
    const requestId = saved?.id ?? (retry ? failed.id : crypto.randomUUID())
    const reply = beginReply(requestId, submitted, model, request.connection, saved, attachmentOnly)
    reply.apiRequest = 'text'
    if (saved && !attachmentOnly && !question && !draftFiles) reply.draft = savedDocumentDraft(submitted) ?? submitted
    incoming.current = reply
    if (!preserveDraft) setQuestion('')
    setHistoryBusy(true)
    try {
      const { questionAt } = saved ?? await saveTurn({
        chatId, id: requestId, question: submitted, model, files, stage: 'question', reply: '', connection: 'openai-api', effort,
        accountKey: linkedAccount,
        previousTurnId: connection === 'chatgpt' ? lastSavedId.current : undefined,
      })
      lastSavedId.current = requestId
      setConnection('openai-api')
      const attachments = saved?.attachments ?? files?.map(({ name, mime, size }) => ({ name, mime, size }))
      reply.savedQuestion = {
        id: requestId, question: submitted, model, connection: 'openai-api', reply: '', attachments, questionAt,
        ...(attachmentOnly && { attachmentOnly }),
      }
      setExchanges(previous => previous.map(item =>
        item.id === requestId ? { ...item, model, attachments, questionAt: questionAt ?? item.questionAt } : item
      ))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not save this question.')
      retryTurn.current = files ? null : { id: requestId, question: submitted, model, reply: '' }
      restoreDraft(reply)
      return
    } finally {
      setHistoryBusy(false)
    }
    if (reply.cancellationNotice) {
      restoreDraft(reply)
      setError(reply.cancellationNotice)
      return
    }
    try {
      if (files?.length) setDraftFiles(undefined)
      onSent()
      const result = request.speed
        ? await window.askRedstein(submitted, chatId, requestId, model, effort, linkedAccount, request.speed)
        : await window.askRedstein(submitted, chatId, requestId, model, effort, ...(linkedAccount ? [linkedAccount] : []))
      if (incoming.current !== reply) return
      if ('error' in result) throw new Error(result.error)
      if (!result.reply.trim()) throw new Error('OpenAI returned an empty reply. Try again.')
      const statistics = finishReply(reply, request, result)
      void saveReply({
        chatId, id: requestId, question: submitted, model, reply: result.reply, stage: 'completed', statistics,
        connection: 'openai-api', effort, accountKey: linkedAccount,
      }, onDocument)
    } catch (failure) {
      if (incoming.current !== reply) return
      restoreDraft(reply)
      setError(failure instanceof Error ? failure.message : 'Could not send the question. Try again.')
    }
  }

  async function stop() {
    const reply = incoming.current
    if (!reply) return
    if (reply.lockingLocal) {
      restoreDraft(reply)
      return
    }
    if (historyBusy) return
    incoming.current = null
    setPending('')
    const exchange = exchanges.find(item => item.id === reply.id)
    if (reply.activity.at(-1)?.stage === 'creatingImage' && exchange?.connection === 'openai-api') {
      setError('Stopped waiting for OpenAI. The image request may still be billed.')
    }
    if (exchange?.reply.trim()) {
      showReply(reply.id, exchange.reply)
      updateActivity(reply, 'stopped')
    } else restoreDraft(reply)
    if (reply.reading) {
      reply.reading.abort()
      return
    }
    await stopRequest(reply.id)
  }

  async function stopRequest(requestId: string) {
    setHistoryBusy(true)
    try {
      await window.stopRedstein(requestId)
    } catch {
      setError('The cancellation could not be confirmed.')
    } finally {
      setHistoryBusy(false)
    }
  }

  function clearDraftError() {
    if (unsavedTurn) return
    setFailedActivity(undefined)
    setError('')
    setUsageLimit(false)
  }

  function changeQuestion(value: string) {
    setQuestion(value)
    clearDraftError()
  }

  function changeDraftFiles(files: DraftAttachment[], destination: Destination, planAccountKey?: string) {
    const target = draftFiles ?? { destination, ...(destination === 'chatgpt' && { accountKey: planAccountKey }) }
    setDraftFiles(files.length ? { ...target, files } : undefined)
    if (target.destination !== 'api') clearDraftError()
  }

  function retrySave() {
    if (!unsavedTurn || historyBusy) return
    setError('')
    void saveReply(unsavedTurn.turn, unsavedTurn.onDocument)
  }

  return {
    connection, accountKey, localOnly,
    question, changeQuestion, draftFiles, changeDraftFiles, exchanges, pending, historyBusy, error, clearDraftError, usageLimit,
    failedActivity,
    send, sendPlan, sendAPIImage, stop, savedRetryForDraft, retrySave: unsavedTurn ? retrySave : undefined,
  }
}
