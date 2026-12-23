import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode, type Ref } from 'react'
import type { Attachment } from '../../bridge/attachments'
import type { ChatMetadata, Exchange, MessageTimes } from '../../bridge/chat'
import type { Project } from '../../bridge/projects'
import { modelName } from '../../shared/modelName'
import { motionEnabled } from '../../shared/hooks/useMotionPreference'
import { playComposerTransition } from '../../shared/motion'
import { ChatComposer } from '../composer/ChatComposer'
import type { ComposerSelectorsProps } from '../composer/ComposerSelectors'
import type { ChatModelSelection } from '../models/useChatModel'
import { useChatBinding, type ApiChoice } from '../models/useChatBinding'
import { isLlama, isLocal, isOllama } from '../models/localConnections'
import { ChatTranscript } from '../transcript/ChatTranscript'
import { chatGPTTitle } from './chatGPTTitle'
import { useChatSession, type SavedTurn } from './useChatSession'
import { useLocalPreparation } from './useLocalPreparation'
import './ChatSession.css'

type BranchStart = { exchanges: Exchange[]; turn: Exchange; request: ApiChoice }

export type SessionStatus = {
  projectId: string | null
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
  ProjectContextBar: ComponentProps<typeof ChatComposer>['ProjectContextBar']
  insertRef: Ref<(text: string) => void>
  canvasOpen: boolean
  onCanvas: () => void
  onDocument?: (markdown: string) => void
  onReplyCanvas?: (reply: Exchange) => void
  onExportReply: (reply: Exchange) => void
  selectors: ComposerSelectorsProps
  project?: Project
  keepDraftProject: boolean
  start?: BranchStart
  onBranch: (turnId: string, question: string, request: ApiChoice, files?: Attachment[]) => Promise<void>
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
  updateSession: (id: string, status: SessionStatus | null) => void
}

export function ChatSession({ initialModel, ProjectContextBar, chatId, project, onDocument, keepDraftProject, selectors, active, initialExchanges, title: chatTitle, actions, archived,
  historyError, saveTurn, updateSession, selection, start, onBranch, initialLocalOnly, initialAccountKey, initialConnection, initialMode, insertRef, canvasOpen, onCanvas, onReplyCanvas, onExportReply }: ChatSessionProps) {
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [edit, setEdit] = useState<{ id: string; text: string; files: Attachment[]; keepOriginalFiles: boolean } | null>(null)
  const [branching, setBranching] = useState(false)
  const [branchError, setBranchError] = useState('')

  const {
    connection, accountKey, localOnly,
    question, changeQuestion, exchanges, pending, historyBusy, error, usageLimit,
    send, sendPlan, stop, savedRetryForDraft, retrySave,
  } = useChatSession({ chatId, initialExchanges, saveTurn, initialLocalOnly, initialConnection, initialAccountKey })
  const { request, planRequest, planTurn, onPlanFailure, refreshLocalChoice, ...binding } = useChatBinding(
    active, selection, exchanges, chatId, !!question || !!attachments.length, accountKey, start?.request, connection, localOnly, initialMode, initialModel
  )
  const last = exchanges.at(-1)
  const stopped = last?.activity?.at(-1)?.stage === 'stopped'
  const input = useRef<HTMLTextAreaElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const followLatest = useRef(true)

  const firstQuestion = planTurn
    ? exchanges.find(item => item.activity?.at(-1)?.stage !== 'stopped')?.question ?? exchanges[0]?.question
    : exchanges[0]?.question
  const provisionalTitle = useMemo(() => planTurn && firstQuestion
    ? chatGPTTitle(firstQuestion) : firstQuestion, [planTurn, firstQuestion])
  const keepDraft = Boolean(exchanges.some(item => item.activity?.at(-1)?.stage === 'stopped') || keepDraftProject || question || attachments.length || error || edit || branchError)
  const draftName = question.trim() || attachments[0]?.name
  const draftTitle = !active && !firstQuestion && draftName
    ? `Draft · ${draftName.slice(0, 60)}`
    : undefined
  const preparation = useLocalPreparation(active, chatId, project?.id, question, exchanges, binding.localChoice, localOnly)
  const preparing = preparation.phase !== 'idle'
  const loadingModel = preparation.phase === 'loading'
  const isNewChat = !exchanges.length && !loadingModel
  const saving = historyBusy || !!retrySave || branching || preparing
  const apiChat = !localOnly && (!connection || connection === 'openai-api')
  const canBranch = apiChat && !binding.linkedAccountKey
  const canRetry = apiChat && !!request && !pending && !saving && !edit
  const canAct = canBranch && !planTurn && !pending && !saving && !edit
  useEffect(() => { setBranchError('') }, [request?.model])
  useImperativeHandle(insertRef, () => (text: string) => {
    if (pending || saving || planTurn) return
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

  async function branch(id: string, text: string) {
    if (!canBranch || !request || pending || saving || !text.trim()) return
    setBranching(true)
    setBranchError('')
    try {
      await onBranch(id, text.trim(), request, edit?.files.length ? edit.files : undefined)
      setEdit(null)
    } catch (failure) {
      setBranchError(failure instanceof Error ? failure.message : 'Could not create a new chat.')
    } finally {
      setBranching(false)
    }
  }

  const assignedProject = useRef(project?.id)
  useLayoutEffect(() => { assignedProject.current = project?.id }, [project?.id])

  function submit(exchange?: Exchange, draftDocument = false) {
    if (preparing) return
    const openDraft = draftDocument && onDocument ? (markdown: string) => {
      if (assignedProject.current === project?.id) onDocument(markdown)
    } : undefined
    setBranchError('')
    if (planRequest && !exchange && !attachments.length) {
      followLatest.current = true
      const sendMessage = () => void sendPlan(planRequest, onPlanFailure, openDraft)
      if (planRequest.connection !== 'chatgpt' && planRequest.autoLoad) {
        void preparation.prepare(planRequest, sendMessage, refreshLocalChoice)
      } else sendMessage()
      return
    }
    if (!request) return
    const { model, effort } = request
    const saved = exchange ?? (attachments.length ? undefined : savedRetryForDraft(draftDocument))
    if (saved?.model && saved.model !== model) {
      if (!canBranch || draftDocument) {
        setBranchError(`Select ${modelName(saved.model)} in API to retry this message. To use another model, change the text and send it as a new message.`)
        return
      }
      void branch(saved.id, saved.question)
      return
    }
    followLatest.current = true
    void send(request, () => {
      if (!exchanges.some(turn => isLocal(turn.connection))) selection.rememberModel(model, effort)
      if (!saved) setAttachments([])
    }, saved, !saved && attachments.length ? attachments : undefined, binding.linkedAccountKey, openDraft)
  }

  useLayoutEffect(() => {
    updateSession(chatId, pending || saving || keepDraft
      ? { replying: !!pending, saving, provisionalTitle, draftTitle, projectId: project?.id ?? null }
      : null)
  }, [chatId, project?.id, pending, saving, keepDraft, provisionalTitle, draftTitle, updateSession])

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
  const title = isNewChat ? project?.name ?? 'Ask Redstein' : chatTitle ?? provisionalTitle ?? draftName
  return (
    <main className={isNewChat ? 'chat-screen chat-column new-chat-screen' : 'chat-screen chat-column'} aria-labelledby="chat-title">
      {isNewChat ? <h1 id="chat-title">{title}</h1> : (
        <header className="conversation-header">
          {project && <span className="project-label" title={project.name}>{project.name}</span>}
          <h1 id="chat-title" title={title}>{title}</h1>
          {archived && <span className="archived-label">Archived</span>}
          {!pending && !saving && actions}
        </header>
      )}
      <ChatTranscript
        loadingQuestion={loadingModel ? question.trim() : undefined}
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
          setEdit({ id: exchange.id, text: exchange.question, files: [], keepOriginalFiles: !!exchange.attachments?.length })
          input.current?.focus()
        } : undefined}
        onRetry={canRetry ? submit : undefined}
        onRegenerate={canAct && request ? exchange => void branch(exchange.id, exchange.question) : undefined}
        onOpenSource={window.openChatSource}
        onScroll={event => {
          const log = event.currentTarget
          followLatest.current = log.scrollHeight - log.clientHeight - log.scrollTop <= 2
        }}
      />
      {isOllama(connection) || (localOnly && connection && !isLlama(connection)) ? (
        <p className="composer-notices" role="status">This saved chat is read-only. Start a new chat to send messages.</p>
      ) : <ChatComposer
        ProjectContextBar={ProjectContextBar}
        canvasOpen={canvasOpen}
        onCanvas={onCanvas}
        onDraftDocument={onDocument ? () => submit(undefined, true) : undefined}
        project={project}
        selectors={selectors}
        attachments={edit?.files ?? attachments}
        keepOriginalFiles={edit?.keepOriginalFiles}
        onAttachmentsChange={files => {
          if (edit) setEdit(current => current && { ...current, files })
          else setAttachments(files)
        }}
        placeholder={isNewChat ? 'What would you like to work on?' : undefined}
        inputRef={input}
        question={loadingModel ? '' : edit?.text ?? question}
        pending={!!pending}
        historyBusy={historyBusy || branching}
        preparationPhase={preparation.phase}
        error={preparation.error || branchError || (edit || preparing ? '' : error) || historyError}
        selection={selection}
        model={request?.model ?? ''}
        {...binding}
        planTurn={planTurn}
        usageLimit={usageLimit && !!planRequest}
        planNotice={binding.planNotice || (planTurn && stopped && !pending && !error && !historyError
          ? 'Stopped replies stay on this PC until exit and are excluded from follow-ups.'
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
