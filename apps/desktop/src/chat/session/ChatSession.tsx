import { localImageCheckpoint, localImageSubject, subscribeToImageSettings, wantsImage } from './imageIntent'
import { pixelArt } from '../../shared/pixelArt'
import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type Ref } from 'react'
import type { Attachment } from '../../bridge/attachments'
import type { ChatMetadata, Exchange, MessageTimes } from '../../bridge/chat'
import { modelName } from '../../shared/modelName'
import { motionEnabled } from '../../shared/hooks/useMotionPreference'
import { playComposerTransition } from '../../shared/motion'
import { imageModes } from '../attachments/images/imageModes'
import { ChatComposer } from '../composer/ChatComposer'
import type { ChatModelSelection } from '../models/useChatModel'
import { useChatBinding, type ApiChoice } from '../models/useChatBinding'
import { isLlama, isLocal, isOllama } from '../models/localConnections'
import { ChatTranscript } from '../transcript/ChatTranscript'
import { canvasIntent, savedDocumentDraft, shouldOpenCanvas } from './canvasIntent'
import { chatGPTTitle } from './chatGPTTitle'
import { attachmentPrompt, useChatSession } from './useChatSession'
import type { SavedTurn } from './saveDesktopTurn'
import { useLocalPreparation } from './useLocalPreparation'
import './ChatSession.css'

type BranchStart = { exchanges: Exchange[]; turn: Exchange; request: ApiChoice }

export type SessionStatus = {
  replying: boolean
  saving: boolean
  start?: BranchStart
  provisionalTitle?: string
  draftTitle?: string
}

type ChatSessionProps = {
  initialLocalOnly?: boolean
  initialModel?: string
  initialAccountKey?: string | null
  insertRef: Ref<(text: string) => void>
  canvasOpen: boolean
  onCanvas: () => void
  onDocument?: (markdown: string) => void
  onReplyCanvas?: (reply: Exchange) => void
  canvasDisabled: boolean
  onExportReply: (reply: Exchange) => void
  start?: BranchStart
  onBranch: (turnId: string, question: string, request: ApiChoice, files?: Attachment[], attachmentOnly?: boolean) => Promise<void>
  selection: ChatModelSelection
  chatId: string
  active: boolean
  initialExchanges: Exchange[]
  initialConnection?: ChatMetadata['connection']
  initialMode?: ChatMetadata['mode']
  title?: string
  actions: ReactNode
  archived?: boolean
  historyError: string
  saveTurn: (turn: SavedTurn) => Promise<MessageTimes>
  rememberPreviews: (chatId: string, turn: Exchange) => void
  updateSession: (id: string, status: SessionStatus | null) => void
}

export function ChatSession({ initialModel, chatId, active, initialExchanges, title: chatTitle, actions, archived, rememberPreviews,
  historyError, saveTurn, updateSession, selection, start, onBranch, initialLocalOnly, initialAccountKey, initialConnection, initialMode,
  insertRef, canvasOpen, canvasDisabled, onCanvas, onDocument, onReplyCanvas, onExportReply }: ChatSessionProps) {
  const [edit, setEdit] = useState<{ id: string; text: string; files: Attachment[]; keepOriginalFiles: boolean } | null>(null)
  const [branching, setBranching] = useState(false)
  const [branchError, setBranchError] = useState('')

  const {
    connection, accountKey, localOnly: locked,
    question, changeQuestion, draftFiles, changeDraftFiles, exchanges, pending, historyBusy, error, clearDraftError, usageLimit,
    send, sendPlan, sendAPIImage, stop, savedRetryForDraft, retrySave,
  } = useChatSession({
    chatId, initialExchanges, saveTurn, initialLocalOnly, initialConnection, initialAccountKey,
    onCompletedReply: turn => {
      if (onReplyCanvas && (turn.replyImage || pixelArt(turn.reply))) onReplyCanvas(turn)
      else if (onDocument && shouldOpenCanvas(turn.question, turn.reply)) onDocument(turn.reply)
    },
  })
  const attachments = draftFiles?.files ?? []
  const localOnly = locked || isLlama(connection)
  const { request, planRequest, planTurn, onPlanFailure, refreshLocalChoice, ...binding } = useChatBinding(
    active, selection, exchanges, chatId, !!question || !!attachments.length, accountKey, start?.request, connection, localOnly, initialMode, initialModel
  )
  const directChatGPT = binding.isChatGPT && binding.planMode === 'chat'
  const fileDestination = binding.localChoice ? 'local' : directChatGPT ? 'chatgpt' : 'api'
  const fileDestinationMismatch = !edit && !!draftFiles && (draftFiles.destination !== fileDestination ||
    (directChatGPT && !!binding.planAccountKey && binding.planAccountKey !== draftFiles.accountKey))
  const last = exchanges.at(-1)
  const localTextPending = last?.id === pending && isLlama(last.connection)
    && !last.activity?.some(event => event.stage === 'creatingImage')
  const imageSubject = localImageSubject(question, last, binding.localChoice)
  const imageRequest = !edit && (!!imageSubject || wantsImage(question))
  const intent = edit || imageRequest ? null : canvasIntent(question)
  const localImage = imageRequest && !!binding.localChoice
  const checkpoint = useSyncExternalStore(subscribeToImageSettings, () => localImage ? localImageCheckpoint() : null)
  const apiImage = imageRequest && !localImage && !localOnly
  let imageNotice: string | undefined
  if (imageRequest && attachments.length) {
    imageNotice = 'Remove attachments to generate an image. Only a text prompt is supported.'
  } else if (localImage && !checkpoint) {
    imageNotice = 'Choose an image checkpoint in Settings > AI connections > Local > Image tools.'
  } else if (apiImage && (binding.isChatGPT || binding.linkedAccountKey || connection === 'chatgpt')) {
    imageNotice = "Image generation isn't available through this ChatGPT connection. Start a new OpenAI API chat for separately billed images."
  }
  const stopped = last?.activity?.at(-1)?.stage === 'stopped'
  const input = useRef<HTMLTextAreaElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const followLatest = useRef(true)

  const preparation = useLocalPreparation(active, chatId, question, exchanges, binding.localChoice, localOnly, undefined, draftFiles?.files)
  const preparing = preparation.phase !== 'idle'
  const loadingModel = preparation.phase === 'loading'
  const replying = preparing || !!pending
  const firstQuestion = planTurn
    ? exchanges.find(item => item.activity?.at(-1)?.stage !== 'stopped')?.question ?? exchanges[0]?.question
    : exchanges[0]?.question
  const titleSource = firstQuestion ?? (preparing ? question.trim() || attachmentPrompt : undefined)
  const provisionalTitle = useMemo(() => (planTurn || preparing) && titleSource
    ? chatGPTTitle(titleSource) : titleSource, [planTurn, preparing, titleSource])
  const keepDraft = Boolean(exchanges.some(item => item.activity?.at(-1)?.stage === 'stopped') || question || attachments.length || error || edit || branchError)
  const draftName = question.trim() || attachments[0]?.name
  const draftTitle = !active && !firstQuestion && draftName
    ? `Draft · ${draftName.slice(0, 60)}`
    : undefined
  const isNewChat = !exchanges.length && !loadingModel
  const saving = historyBusy || !!retrySave || branching || preparing
  const apiChat = !localOnly && (!connection || connection === 'openai-api')
  const canBranch = apiChat && !binding.linkedAccountKey
  const canRetry = apiChat && !!request && !pending && !saving && !edit
  const canAct = canBranch && !planTurn && !pending && !saving && !edit
  useEffect(() => { setBranchError('') }, [request?.model])
  useImperativeHandle(insertRef, () => (text: string) => {
    if (pending || saving) return
    const draft = edit?.text ?? question
    const next = draft ? draft + '\n\n' + text : text
    if (edit) setEdit({ ...edit, text: next })
    else changeQuestion(next)
    requestAnimationFrame(() => input.current?.focus())
  })
  const started = useRef(false)
  useEffect(() => {
    if (!start || started.current) return
    started.current = true
    const { model, effort } = start.request
    void send(start.request, () => selection.rememberModel(model, effort), start.turn)
  }, [start, send, selection])

  async function branch(id: string, text: string, attachmentOnly = false) {
    const prompt = text.trim()
    if (!canBranch || !request || pending || saving || (!prompt && !edit?.files.length && !edit?.keepOriginalFiles)) return
    setBranching(true)
    setBranchError('')
    try {
      await onBranch(id, prompt || attachmentPrompt, request, edit?.files.length ? edit.files : undefined, attachmentOnly || !prompt)
      setEdit(null)
    } catch (failure) {
      setBranchError(failure instanceof Error ? failure.message : 'Could not create a new chat.')
    } finally {
      setBranching(false)
    }
  }

  function submit(exchange?: Exchange) {
    if (preparing || fileDestinationMismatch) return
    const { hasImages, requireVision, needsReview } = imageModes(attachments)
    if (needsReview || (requireVision && !binding.localChoice?.visionSupported)) return
    if (hasImages && (exchange || intent === 'open' || draftFiles?.destination !== 'local' || !binding.localChoice)) return
    if (draftFiles?.destination === 'chatgpt' && (exchange || intent === 'open' || !directChatGPT)) return
    setBranchError('')
    if (!exchange && intent === 'open') {
      if (canvasDisabled) return
      if (!canvasOpen) onCanvas()
      changeQuestion('')
      return
    }
    const wantsDocument = exchange ? !!savedDocumentDraft(exchange.question) : intent === 'draft'
    if (wantsDocument && !onDocument) {
      if (!canvasOpen) onCanvas()
      setBranchError('Save or discard your Canvas edits before requesting another draft.')
      return
    }
    if (!exchange && imageNotice) return
    if (!exchange && apiImage) {
      if (!request || planRequest) return
      followLatest.current = true
      void sendAPIImage(request, () => selection.rememberModel(request.model, request.effort))
      return
    }
    const openDraft = wantsDocument ? onDocument : undefined
    if (planRequest && !exchange) {
      if (attachments.length && !isLlama(planRequest.connection) && !directChatGPT) return
      followLatest.current = true
      if (localImage) {
        if (!isLlama(planRequest.connection) || !checkpoint || checkpoint !== localImageCheckpoint()) return
        void sendPlan(planRequest, onPlanFailure, undefined, { imageCheckpoint: checkpoint, imageSubject })
        return
      }
      const sendMessage = () => void sendPlan(planRequest, onPlanFailure, openDraft)
      if (planRequest.connection !== 'chatgpt' && (planRequest.autoLoad || requireVision)) {
        void preparation.prepare(planRequest, sendMessage, refreshLocalChoice, requireVision)
      } else sendMessage()
      return
    }
    if (!request || !attachments.every(file => 'data' in file)) return
    const { model, effort } = request
    const saved = exchange ?? (attachments.length ? undefined : savedRetryForDraft(wantsDocument))
    if (saved?.model && saved.model !== model) {
      if (!canBranch || wantsDocument) {
        setBranchError(`Select ${modelName(saved.model)} in API to retry this message. To use another model, change the text and send it as a new message.`)
        return
      }
      void branch(saved.id, saved.question, saved.attachmentOnly)
      return
    }
    followLatest.current = true
    void send(request, () => {
      if (!exchanges.some(turn => isLocal(turn.connection))) selection.rememberModel(model, effort)
    }, saved, !saved && attachments.length ? attachments : undefined, binding.linkedAccountKey, openDraft)
  }

  useLayoutEffect(() => {
    if (last?.activity?.at(-1)?.stage === 'received') rememberPreviews(chatId, last)
  }, [chatId, last, rememberPreviews])

  useLayoutEffect(() => {
    updateSession(chatId, replying || saving || keepDraft
      ? { replying, saving, provisionalTitle, draftTitle }
      : null)
  }, [chatId, replying, saving, keepDraft, provisionalTitle, draftTitle, updateSession])

  useEffect(() => { if (active) input.current?.focus() }, [active])
  useLayoutEffect(() => {
    followLatest.current = true
  }, [active, chatId])
  useLayoutEffect(() => {
    const log = transcript.current
    if (active && log && followLatest.current) log.scrollTop = log.scrollHeight
  }, [active, chatId, exchanges, pending, loadingModel])

  const wasNew = useRef(false)
  useLayoutEffect(() => {
    if (active && wasNew.current && !isNewChat && motionEnabled()) {
      playComposerTransition(input.current?.form ?? null)
    }
    wasNew.current = active && isNewChat
  }, [active, isNewChat])

  if (!active) return null
  const title = isNewChat ? 'Ask Redstein' : chatTitle ?? provisionalTitle ?? draftName
  return (
    <main className={isNewChat ? 'chat-screen chat-column new-chat-screen' : 'chat-screen chat-column'} aria-labelledby="chat-title">
      {isNewChat ? <h1 id="chat-title">{title}</h1> : (
        <header className="conversation-header">
          <h1 id="chat-title" title={title}>{title}</h1>
          {archived && <span className="archived-label">Archived</span>}
          {!pending && !saving && actions}
        </header>
      )}
      <ChatTranscript
        loadingQuestion={loadingModel ? draftName : undefined}
        local={isLocal(initialConnection)} llamaChat={isLlama(connection)}
        onExport={onExportReply}
        onCanvas={onReplyCanvas}
        chatId={chatId}
        onImageLoad={() => {
          const log = transcript.current
          if (log && followLatest.current) log.scrollTop = log.scrollHeight
        }}
        ref={transcript}
        exchanges={exchanges}
        pending={pending}
        onEdit={canAct ? exchange => {
          setBranchError('')
          setEdit({ id: exchange.id, text: exchange.attachmentOnly ? '' : exchange.question, files: [], keepOriginalFiles: !!exchange.attachments?.length })
          input.current?.focus()
        } : undefined}
        onRetry={canRetry ? submit : undefined}
        onRegenerate={canAct && request ? exchange => void branch(exchange.id, exchange.question, exchange.attachmentOnly) : undefined}
        onOpenSource={window.openChatSource}
        onScroll={event => {
          const log = event.currentTarget
          followLatest.current = log.scrollHeight - log.clientHeight - log.scrollTop <= 2
        }}
      />
      {isOllama(connection) || (localOnly && connection && !isLlama(connection)) ? (
        <p className="composer-notices" role="status">This saved chat is read-only. Start a new chat to send messages.</p>
      ) : <ChatComposer
        imageNotice={imageNotice}
        apiImage={!!request && apiImage && !imageNotice}
        canvasCommand={intent === 'open'}
        canvasDisabled={canvasDisabled}
        allowLocalFiles={!!binding.localChoice && !edit}
        fileDestinationMismatch={fileDestinationMismatch}
        attachments={edit?.files ?? attachments}
        keepOriginalFiles={edit?.keepOriginalFiles}
        onAttachmentsChange={files => {
          if (!edit) changeDraftFiles(files, fileDestination, binding.planAccountKey)
          else if (files.every(file => 'data' in file)) setEdit(current => current && { ...current, files })
        }}
        placeholder={isNewChat ? 'What would you like to work on?' : undefined}
        inputRef={input}
        question={loadingModel ? '' : edit?.text ?? question}
        pending={!!pending}
        allowDraftWhileReplying={localTextPending}
        historyBusy={historyBusy || branching}
        preparationPhase={preparation.phase}
        error={preparation.error || branchError || (edit || preparing ? '' : error) || historyError}
        selection={selection}
        model={request?.model ?? ''}
        {...binding}
        onLocalModelChange={binding.onLocalModelChange && (next => {
          if (binding.localChoice && binding.localChoice.model !== next.model) clearDraftError()
          binding.onLocalModelChange?.(next)
        })}
        planTurn={planTurn}
        usageLimit={usageLimit && !!planRequest}
        planNotice={binding.planNotice || (stopped && !pending && !error && !historyError
          ? 'Stopped replies stay on this PC until exit and are excluded from follow-ups.'
          : canRetry && last?.attachments?.length && !last.reply && !attachments.length
          ? 'Choose Retry to resend the saved files. A new message only includes files you attach.'
          : undefined)}
        onQuestionChange={value => {
          setBranchError('')
          if (edit) setEdit(current => current && { ...current, text: value })
          else changeQuestion(value)
        }}
        onCancelEdit={edit ? () => {
          setEdit(null)
          setBranchError('')
          input.current?.focus()
        } : undefined}
        onSend={() => edit ? void branch(edit.id, edit.text) : submit()}
        onStop={() => {
          if (loadingModel) preparation.cancel()
          else void stop()
          input.current?.focus()
        }}
        onRetrySave={retrySave}
      />}
    </main>
  )
}
