import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode, type Ref } from 'react'
import type { Attachment } from '../../bridge/attachments'
import type { ChatMetadata, Exchange, MessageTimes } from '../../bridge/chat'
import { modelName } from '../../shared/modelName'
import type { Project } from '../../bridge/projects'
import { motionEnabled } from '../../shared/hooks/useMotionPreference'
import { playComposerTransition } from '../../shared/motion'
import { ChatComposer } from '../composer/ChatComposer'
import type { ComposerSelectorsProps } from '../composer/ComposerSelectors'
import type { ChatModelSelection } from '../models/useChatModel'
import { useChatBinding, type ApiChoice } from '../models/useChatBinding'
import { ChatTranscript } from '../transcript/ChatTranscript'
import { useChatSession, type SavedTurn } from './useChatSession'
import './ChatSession.css'

type BranchStart = { exchanges: Exchange[]; turn: Exchange; request: ApiChoice }

export type SessionStatus = {
  projectId: string | null
  replying: boolean
  saving: boolean
  start?: BranchStart
  firstQuestion?: string
  draftTitle?: string
}

type ChatSessionProps = {
  onNewChat: () => void
  ProjectContextBar: ComponentProps<typeof ChatComposer>['ProjectContextBar']
  insertRef: Ref<(text: string) => void>
  canvasOpen: boolean
  onCanvas: () => void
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
  title?: string
  actions: ReactNode
  archived?: boolean
  historyError: string
  saveTurn: (turn: SavedTurn) => Promise<MessageTimes>
  updateSession: (id: string, status: SessionStatus | null) => void
}

export function ChatSession({ ProjectContextBar, chatId, project, keepDraftProject, selectors, active, initialExchanges, title: chatTitle, actions, archived,
  historyError, saveTurn, updateSession, selection, start, onBranch, onNewChat, initialConnection, insertRef, canvasOpen, onCanvas, onReplyCanvas, onExportReply }: ChatSessionProps) {
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [edit, setEdit] = useState<{ id: string; text: string; files: Attachment[]; keepOriginalFiles: boolean } | null>(null)
  const [branching, setBranching] = useState(false)
  const [branchError, setBranchError] = useState('')

  const {
    question, changeQuestion, exchanges, pending, historyBusy, error,
    send, sendPlan, stop, savedRetryForDraft, retrySave, canSkipAnimation,
  } = useChatSession({ chatId, initialExchanges, saveTurn })
  const isNewChat = exchanges.length === 0
  const { request, planRequest, planTurn, ...binding } = useChatBinding(
    active, selection, initialExchanges, isNewChat, start?.request, initialConnection
  )
  const last = exchanges.at(-1)
  const stopped = last?.activity?.at(-1)?.stage === 'stopped'
  const input = useRef<HTMLTextAreaElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const followLatest = useRef(true)

  const firstQuestion = exchanges[0]?.question
  const keepDraft = Boolean(stopped || keepDraftProject || question || attachments.length || error || edit || branchError)
  const draftName = question.trim() || attachments[0]?.name
  const draftTitle = !active && !firstQuestion && draftName
    ? `Draft · ${draftName.slice(0, 60)}`
    : undefined
  const saving = historyBusy || !!retrySave || branching
  const canAct = !planTurn && !pending && !saving && !edit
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
    if (!request || pending || saving || !text.trim()) return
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

  function submit(exchange?: Exchange) {
    if (planRequest && !exchange && !attachments.length) {
      followLatest.current = true
      void sendPlan(planRequest)
      return
    }
    if (!request) return
    const { model, effort } = request
    const saved = exchange ?? (attachments.length ? undefined : savedRetryForDraft())
    if (saved?.model && saved.model !== model) {
      void branch(saved.id, saved.question)
      return
    }
    setBranchError('')
    followLatest.current = true
    void send(request, () => {
      selection.rememberModel(model, effort)
      if (!saved) setAttachments([])
    }, saved, !saved && attachments.length ? attachments : undefined)
  }

  useLayoutEffect(() => {
    updateSession(chatId, pending || saving || keepDraft
      ? { replying: !!pending, saving, firstQuestion, draftTitle, projectId: project?.id ?? null }
      : null)
  }, [chatId, project?.id, pending, saving, keepDraft, firstQuestion, draftTitle, updateSession])

  useEffect(() => { if (active) input.current?.focus() }, [active])
  useLayoutEffect(() => {
    followLatest.current = true
  }, [active, chatId])
  useLayoutEffect(() => {
    const log = transcript.current
    if (active && log && followLatest.current) log.scrollTop = log.scrollHeight
  }, [active, chatId, exchanges, pending])

  const wasNew = useRef(false)
  useLayoutEffect(() => {
    if (active && wasNew.current && !isNewChat && motionEnabled()) {
      playComposerTransition(input.current?.form ?? null)
    }
    wasNew.current = active && isNewChat
  }, [active, isNewChat])

  if (!active) return null
  const title = isNewChat ? project?.name ?? 'Ask Redstein' : chatTitle ?? exchanges[0].question
  return (
    <main className={isNewChat ? 'chat-screen new-chat-screen' : 'chat-screen'} aria-labelledby="chat-title">
      {isNewChat ? <h1 id="chat-title">{title}</h1> : (
        <header className="conversation-header">
          {project && <span className="project-label" title={project.name}>{project.name}</span>}
          <h1 id="chat-title" title={title}>{title}</h1>
          {archived && <span className="archived-label">Archived</span>}
          {!pending && !saving && actions}
        </header>
      )}
      <ChatTranscript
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
        onRetry={canAct && request ? submit : undefined}
        onRegenerate={canAct && request ? exchange => void branch(exchange.id, exchange.question) : undefined}
        onOpenSource={window.openChatSource}
        onScroll={event => {
          const log = event.currentTarget
          followLatest.current = log.scrollHeight - log.clientHeight - log.scrollTop <= 2
        }}
      />
      {planTurn && !pending ? (
        <footer className="plan-chat-footer">
          <div>
            <strong role="group" aria-label="Chat connection">ChatGPT</strong>
            {last?.model && <span title={last.model}>{modelName(last.model)}</span>}
            {error || historyError ? <span role="alert">{error || historyError}</span> :
              <span role="status">{stopped ? 'This temporary chat closes when you exit Redstein.' :
                historyBusy ? 'Saving…' : 'Saved locally'}</span>}
          </div>
          {retrySave && <button type="button" disabled={historyBusy} onClick={retrySave}>Retry saving reply</button>}
          <button type="button" onClick={onNewChat}>Start new chat</button>
        </footer>
      ) : <ChatComposer
        ProjectContextBar={ProjectContextBar}
        canvasOpen={canvasOpen}
        onCanvas={onCanvas}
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
        question={edit?.text ?? question}
        pending={!!pending}
        canSkipAnimation={canSkipAnimation}
        historyBusy={historyBusy || branching}
        error={branchError || (edit ? '' : error) || historyError}
        selection={selection}
        model={request?.model ?? ''}
        {...binding}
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
          void stop()
          input.current?.focus()
        }}
        onRetrySave={retrySave}
      />}
    </main>
  )
}
