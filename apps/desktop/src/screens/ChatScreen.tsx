import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react'
import type { CanvasBridge } from './canvasTypes'
import { CanvasPanel } from './CanvasPanel'
import { useProjectCanvas } from './useProjectCanvas'
import type { Attachment, AttachmentInfo } from '../components/chat/Attachments'
import { ChatComposer } from '../components/chat/ChatComposer'
import { ChatTranscript } from '../components/chat/ChatTranscript'
import { useChatModel, type ChatModelSelection } from '../chat/models/useChatModel'
import { useChatSession, type Exchange, type MessageTimes, type SavedTurn } from '../hooks/useChatSession'
import { motionEnabled } from '../hooks/useMotionPreference'
import { playComposerTransition } from '../chatMotion'
import { ChatHistory, type ChatChanges, type ChatSummary } from './ChatHistory'
import { ChatActions } from './ChatActions'
import { ExportChatDialog, type ExportTarget } from './ExportChatDialog'
import { ProjectDialog, type Project } from './ProjectList'
import type { ComposerSelectorsProps } from './ComposerSelectors'
import type { ProjectContextBridge } from './projectContext'
import { RenameChatDialog } from './RenameChatDialog'
import { DeleteChatDialog } from './DeleteChatDialog'
import './ChatScreen.css'

type BranchStart = { exchanges: Exchange[]; turn: Exchange; model: string; effort?: string }

function byProjectName(a: Project, b: Project) {
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
}

declare global {
  interface Window {
    desktopChats: ProjectContextBridge & CanvasBridge & {
      projects(): Promise<{ projects: Project[] } | { error: string }>
      createProject(name: string): Promise<Project | { error: string }>
      renameProject(id: string, name: string): Promise<Project | { error: string }>
      deleteProject(id: string): Promise<{ deleted: boolean } | { error: string }>
      image(chatId: string, turnId: string, position: number): Promise<{ mime: string; data: string } | { error: string }>
      branch(chatId: string, turnId: string, question: string, model: string, files?: Attachment[]): Promise<(ChatSummary & { exchanges: Exchange[] }) | { error: string }>
      list(): Promise<{ chats: ChatSummary[] } | { error: string }>
      update(chatId: string, changes: ChatChanges): Promise<ChatSummary | { error: string }>
      load(chatId: string): Promise<{ exchanges: Exchange[] } | { error: string }>
      delete(chatId: string): Promise<{ deleted: boolean } | { error: string }>
      save(chatId: string, requestId: string, question: string, reply: string, model?: string, files?: Attachment[], projectId?: string): Promise<(MessageTimes & { title: string; projectId?: string; attachments?: AttachmentInfo[]; needs_title: boolean; updatedAt?: string }) | { error: string }>
      generateTitle(chatId: string, turnId: string): Promise<{ title: string } | { error: string }>
    }
    openChatSource(href: string): Promise<boolean>
  }
}

type SessionStatus = {
  projectId: string | null
  replying: boolean
  saving: boolean
  start?: BranchStart
  firstQuestion?: string
  draftTitle?: string
}

export function ChatScreen({ active, onWorkspaceChange }: {
  active: boolean
  onWorkspaceChange: ComposerSelectorsProps['onWorkspaceChange']
}) {
  const selection = useChatModel(active)
  const canvas = useProjectCanvas()

  const [current, setCurrent] = useState<{ id: string; exchanges: Exchange[] }>(
    () => ({ id: crypto.randomUUID(), exchanges: [] })
  )
  const [retained, setRetained] = useState<Record<string, SessionStatus>>({})
  const [historyError, setHistoryError] = useState('')
  const navigation = useRef(0)
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [projectId, setProjectId] = useState<string | null>(null)
  const [creatingForComposer, setCreatingForComposer] = useState(false)
  const projectRevision = useRef(0)
  const [deleting, setDeleting] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [rename, setRename] = useState<ChatSummary | null>(null)
  const [exportTarget, setExportTarget] = useState<ExportTarget | null>(null)
  const [renameError, setRenameError] = useState('')
  const [updating, setUpdating] = useState(false)
  const historyRevision = useRef(0)
  const deletedChats = useRef(new Set<string>())
  const titleRequests = useRef(new Set<string>())

  useLayoutEffect(() => {
    if (!active) navigation.current++
  }, [active])

  useEffect(() => {
    if (!active) return
    const revision = ++projectRevision.current
    window.desktopChats.projects().then(result => {
      if (revision !== projectRevision.current) return
      if ('error' in result) setHistoryError(result.error)
      else setProjects([...result.projects].sort(byProjectName))
    }).catch(() => {
      if (revision === projectRevision.current) setHistoryError('Could not load projects.')
    })
    return () => { projectRevision.current++ }
  }, [active])

  useEffect(() => {
    if (!active) return
    let cancelled = false
    const revision = historyRevision.current
    deletedChats.current.clear()
    async function refreshHistory() {
      try {
        const result = await window.desktopChats.list()
        if (cancelled) return
        if ('error' in result) throw new Error(result.error)
        setChats(current => {
          if (revision === historyRevision.current) return result.chats
          const known = new Set(current.map(chat => chat.id))
          return [...current, ...result.chats.filter(chat => !known.has(chat.id) && !deletedChats.current.has(chat.id))]
        })
      } catch (failure) {
        if (!cancelled) setHistoryError(failure instanceof Error ? failure.message : 'Could not load recent chats.')
      }
    }
    void refreshHistory()
    return () => { cancelled = true }
  }, [active])

  const saveTurn = useCallback(async (turn: SavedTurn, draftProject?: string) => {
    const revision = historyRevision.current
    const result = await window.desktopChats.save(turn.chatId, turn.id, turn.question, turn.reply, turn.model, turn.files, draftProject)
    if ('error' in result) throw new Error(result.error)
    if (turn.files && result.attachments?.length !== turn.files.length) {
      throw new Error('Attachments were not saved. Restart the local API and try again.')
    }
    const historyChanged = revision !== historyRevision.current
    historyRevision.current++
    setChats(current => {
      const existing = current.find(chat => chat.id === turn.chatId)
      const summary = {
        ...existing,
        id: turn.chatId,
        projectId: existing ? existing.projectId : result.projectId,
        title: historyChanged && existing ? existing.title : result.title,
        updatedAt: result.updatedAt ?? existing?.updatedAt,
      }
      return [summary, ...current.filter(chat => chat.id !== turn.chatId)]
    })
    if (turn.completed && result.needs_title && !titleRequests.current.has(turn.chatId)) {
      titleRequests.current.add(turn.chatId)
      void window.desktopChats.generateTitle(turn.chatId, turn.id).then(response => {
        if ('error' in response || !titleRequests.current.has(turn.chatId)) return
        historyRevision.current++
        setChats(current => current.map(chat => chat.id === turn.chatId ? { ...chat, title: response.title } : chat))
      }).catch(() => {}).finally(() => titleRequests.current.delete(turn.chatId))
    }
    return { questionAt: result.questionAt, replyAt: result.replyAt }
  }, [])

  const updateSession = useCallback((id: string, status: SessionStatus | null) => {
    setRetained(previous => {
      if (status) return { ...previous, [id]: status }
      // A new branch reports idle on its first render, before its reply starts.
      if (!previous[id] || previous[id].start) return previous
      const next = { ...previous }
      delete next[id]
      return next
    })
  }, [])

  function openDraft(draftId?: string) {
    navigation.current++
    setHistoryError('')
    setCurrent({ id: draftId ?? crypto.randomUUID(), exchanges: [] })
  }

  function resumeProjectDraft(target: string | null) {
    const draft = Object.keys(retained).find(id =>
      id !== current.id && !retained[id].firstQuestion && retained[id].projectId === target)
    openDraft(draft)
  }

  function selectProject(id: string | null) {
    setProjectId(id)
    resumeProjectDraft(id)
  }

  async function createProject(name: string, forComposer = false) {
    const result = await window.desktopChats.createProject(name)
    if ('error' in result) throw new Error(result.error)
    projectRevision.current++
    setProjects(previous => [...previous, result].sort(byProjectName))
    if (forComposer) await assignProject(result.id)
    else selectProject(result.id)
  }

  async function assignProject(destination: string | null) {
    navigation.current++
    if (destination === 'new') {
      setCreatingForComposer(true)
      return
    }
    if (chats.some(chat => chat.id === current.id)) {
      await updateChat(current.id, { projectId: destination })
      return
    }
    setHistoryError('')
    setProjectId(destination)
    setRetained(previous => {
      const draft = previous[current.id]
      return draft ? { ...previous, [current.id]: { ...draft, projectId: destination } } : previous
    })
  }

  async function renameProject(id: string, name: string) {
    const result = await window.desktopChats.renameProject(id, name)
    if ('error' in result) throw new Error(result.error)
    projectRevision.current++
    setProjects(previous => previous.map(project => project.id === id ? result : project).sort(byProjectName))
  }

  async function deleteProject(id: string) {
    if (canvas.panels[id]?.dirty) throw new Error('Save or discard your Canvas changes before deleting this project.')
    const result = await window.desktopChats.deleteProject(id)
    if ('error' in result) throw new Error(result.error)
    if (!result.deleted) throw new Error('Could not delete this project.')
    canvas.close(id)
    projectRevision.current++
    historyRevision.current++
    setProjects(previous => previous.filter(project => project.id !== id))
    setChats(previous => previous.map(chat => chat.projectId === id ? { ...chat, projectId: null } : chat))
    setRetained(previous => Object.fromEntries(Object.entries(previous).map(([key, session]) =>
      [key, session.projectId === id ? { ...session, projectId: null } : session])))
    if (projectId === id) setProjectId(null)
  }

  async function openChat(id: string) {
    const revision = ++navigation.current
    setHistoryError('')
    if (id === current.id) return
    if (retained[id]) {
      setCurrent({ id, exchanges: [] })
      return
    }
    try {
      const result = await window.desktopChats.load(id)
      if (revision !== navigation.current) return
      if ('error' in result) throw new Error(result.error)
      setCurrent({ id, exchanges: result.exchanges })
    } catch (failure) {
      if (revision === navigation.current) {
        setHistoryError(failure instanceof Error ? failure.message : 'Could not open this chat.')
      }
    }
  }

  async function branchChat(turnId: string, question: string, model: string, effort?: string, files?: Attachment[]) {
    const revision = ++navigation.current
    setHistoryError('')
    const result = await window.desktopChats.branch(current.id, turnId, question, model, ...(files ? [files] : []))
    if ('error' in result) throw new Error(result.error)
    const { id, title, exchanges } = result
    const turn = exchanges.at(-1)
    if (!turn || turn.reply || turn.question !== question || turn.model !== model ||
        (files && turn.attachments?.length !== files.length)) {
      throw new Error('Could not open the new chat.')
    }
    historyRevision.current++
    setChats(previous => [{ id, title, projectId: result.projectId, updatedAt: result.updatedAt }, ...previous.filter(chat => chat.id !== id)])
    updateSession(id, {
      projectId: result.projectId ?? null, replying: true, saving: false,
      firstQuestion: exchanges[0].question, start: { exchanges, turn, model, effort },
    })
    if (revision === navigation.current) setCurrent({ id, exchanges })
  }

  async function updateChat(id: string, changes: ChatChanges) {
    if (updating || deleting || retained[id]?.replying || retained[id]?.saving) return false
    setUpdating(true)
    setHistoryError('')
    setRenameError('')
    try {
      const result = await window.desktopChats.update(id, changes)
      if ('error' in result) throw new Error(result.error)
      historyRevision.current++
      if (changes.title !== undefined) {
        titleRequests.current.delete(id)
        setRename(null)
      }
      setChats(previous => previous.map(chat => chat.id === id ? { ...chat, ...changes } : chat))
      if (changes.projectId !== undefined && id === current.id && projectId) setProjectId(changes.projectId)
      return true
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Could not update this chat.'
      if (changes.title !== undefined) setRenameError(message)
      else setHistoryError(message)
      return false
    } finally {
      setUpdating(false)
    }
  }

  async function deleteChat(id: string) {
    if (deleting || retained[id]?.replying || retained[id]?.saving) return
    setDeleteError('')
    setDeleting(true)
    try {
      const result = await window.desktopChats.delete(id)
      if ('error' in result) throw new Error(result.error)
      if (!result.deleted) throw new Error('Could not delete this chat. Try again.')
      setDeleteId(null)
      historyRevision.current++
      deletedChats.current.add(id)
      setChats(current => current.filter(item => item.id !== id))
      updateSession(id, null)
      if (id === current.id) resumeProjectDraft(projectId)
    } catch (failure) {
      setDeleteError(failure instanceof Error ? failure.message : 'Could not delete this chat.')
    } finally {
      setDeleting(false)
    }
  }

  const busyIds = new Set<string>()
  const protectedIds = new Set<string>()
  const recents = [...chats]
  for (const [id, session] of Object.entries(retained)) {
    if (session.replying) busyIds.add(id)
    if (session.saving) protectedIds.add(id)
    const title = session.firstQuestion ?? session.draftTitle
    if (title && !chats.some(chat => chat.id === id)) {
      recents.unshift({ id, title, projectId: session.projectId })
      protectedIds.add(id)
    }
  }
  const selected = recents.find(chat => chat.id === current.id)
  const chatToDelete = deleteId && chats.find(chat => chat.id === deleteId)
  const sessionIds = new Set([current.id, ...Object.keys(retained)])
  function confirmDelete(id: string) {
    navigation.current++
    setDeleteId(id)
  }
  function openRename(chat: ChatSummary) {
    navigation.current++
    setRenameError('')
    setRename(chat)
  }
  const actions = {
    projects, onRename: openRename, onUpdate: updateChat, onDelete: confirmDelete,
    onExport: (chat: ChatSummary) => setExportTarget({ chat }),
  }
  const projectList = {
    projects, projectId, onSelectProject: selectProject, onCreateProject: createProject,
    onRenameProject: renameProject, onDeleteProject: deleteProject,
  }
  const chatProjects = new Map(chats.map(chat => [chat.id, chat.projectId ?? null]))
  function assignedProject(id: string) {
    if (chatProjects.has(id)) return chatProjects.get(id)
    return retained[id] ? retained[id].projectId : projectId
  }
  const activeProject = assignedProject(current.id)
  const currentSession = retained[current.id]

  return (
    <div className="chat-layout" hidden={!active}>
      {active && <ChatHistory key={projectId} projectList={projectList} chats={recents} selectedId={selected?.id ?? null}
        busyIds={busyIds} protectedIds={protectedIds} disabled={deleting || updating}
        onNew={openDraft} onOpen={openChat} {...actions} />}
      {active && exportTarget && <ExportChatDialog target={exportTarget} onClose={() => setExportTarget(null)} />}
      {active && creatingForComposer && <ProjectDialog action={{ kind: 'create' }}
        close={() => setCreatingForComposer(false)} confirm={name => createProject(name, true)} />}
      {active && rename && <RenameChatDialog title={rename.title} busy={updating} error={renameError}
        onCancel={() => setRename(null)} onConfirm={title => void updateChat(rename.id, { title })} />}
      {active && chatToDelete && <DeleteChatDialog title={chatToDelete.title} busy={deleting} error={deleteError}
        onCancel={() => { setDeleteId(null); setDeleteError('') }} onConfirm={() => deleteChat(chatToDelete.id)} />}
      {Array.from(sessionIds, id => {
        const start = retained[id]?.start
        const assigned = assignedProject(id)
        const isSaved = chatProjects.has(id)
        const project = projects.find(item => item.id === assigned)
        const panel = project && canvas.panels[project.id]
        return (
          <ChatSession key={id} chatId={id} active={active && id === current.id}
            project={project} selection={selection}
            keepDraftProject={id === current.id && !isSaved && assigned !== projectId}
            insertRef={active && id === current.id ? canvas.insert : null}
            canvasOpen={!!panel?.visible}
            onCanvas={() => project && canvas.open(project.id)}
            onReplyCanvas={project && !panel?.dirty ? reply => canvas.open(project.id, reply) : undefined}
            onExportReply={reply => setExportTarget({ reply })}
            selectors={{
              projects, projectId: assigned ?? null, moving: isSaved,
              disabled: deleting || updating, onWorkspaceChange, onProjectChange: assignProject,
            }}
            start={start} onBranch={branchChat}
            initialExchanges={start?.exchanges ?? (id === current.id ? current.exchanges : [])} title={selected?.title}
            archived={selected?.archived}
            actions={selected?.id === id && !deleting && !updating && !protectedIds.has(id)
              ? <ChatActions chat={selected} {...actions} /> : null}
            saveTurn={turn => saveTurn(turn, isSaved ? undefined : project?.id)}
            updateSession={updateSession} historyError={historyError} />
        )
      })}
      {projects.map(project => {
        const panel = canvas.panels[project.id]
        if (!panel) return null
        const visible = active && activeProject === project.id && panel.visible
        return (
          <div key={project.id} className="canvas-dock" hidden={!visible}>
            <CanvasPanel project={project} seed={panel.seed}
              onHide={() => canvas.open(project.id)}
              onClose={() => canvas.close(project.id)} onDirtyChange={panel.onDirtyChange}
              canInsert={visible && !currentSession?.replying && !currentSession?.saving && !updating && !deleting}
              onInsert={text => canvas.insertText(project.id, text)} />
          </div>
        )
      })}
    </div>
  )
}

type ChatSessionProps = {
  insertRef: Ref<(text: string) => void>
  canvasOpen: boolean
  onCanvas: () => void
  onReplyCanvas?: (reply: Exchange) => void
  onExportReply: (reply: Exchange) => void
  selectors: ComposerSelectorsProps
  project?: Project
  keepDraftProject: boolean
  start?: BranchStart
  onBranch: (turnId: string, question: string, model: string, effort?: string, files?: Attachment[]) => Promise<void>
  selection: ChatModelSelection
  chatId: string
  active: boolean
  initialExchanges: Exchange[]
  title?: string
  actions: ReactNode
  archived?: boolean
  historyError: string
  saveTurn: (turn: SavedTurn) => Promise<MessageTimes>
  updateSession: (id: string, status: SessionStatus | null) => void
}

function ChatSession({ chatId, project, keepDraftProject, selectors, active, initialExchanges, title: chatTitle, actions, archived,
  historyError, saveTurn, updateSession, selection, start, onBranch, insertRef, canvasOpen, onCanvas, onReplyCanvas, onExportReply }: ChatSessionProps) {
  const [attachments, setAttachments] = useState<Attachment[]>([])
  const [edit, setEdit] = useState<{ id: string; text: string; files: Attachment[]; keepOriginalFiles: boolean } | null>(null)
  const [branching, setBranching] = useState(false)
  const [branchError, setBranchError] = useState('')
  const [draftModel, setDraftModel] = useState<string | null>(null)
  const [draftEffort, setDraftEffort] = useState('')
  const choice = draftModel ?? selection.lastSent
  const model = selection.list?.models.includes(choice) ? choice : ''
  const efforts = selection.list?.reasoning_efforts[model] ?? []
  const chosenEffort = draftEffort || selection.lastEfforts[model]
  const effort = efforts.includes(chosenEffort) ? chosenEffort : efforts.includes('medium') ? 'medium' : efforts[0]
  useEffect(() => {
    if (draftModel && selection.list && !selection.list.models.includes(draftModel)) {
      setDraftModel('')
      setDraftEffort('')
    }
  }, [draftModel, selection.list])

  const {
    question, changeQuestion, exchanges, pending, historyBusy, error,
    send, stop, savedRetryForDraft, retrySave, canSkipAnimation,
  } = useChatSession({ chatId, initialExchanges, saveTurn })
  const input = useRef<HTMLTextAreaElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  const followLatest = useRef(true)

  const firstQuestion = exchanges[0]?.question
  const keepDraft = Boolean(keepDraftProject || question || attachments.length || error || edit || branchError)
  const draftName = question.trim() || attachments[0]?.name
  const draftTitle = !active && !firstQuestion && draftName
    ? `Draft · ${draftName.slice(0, 60)}`
    : undefined
  const saving = historyBusy || !!retrySave || branching
  const canAct = !pending && !saving && !edit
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
    void send(start.model, start.effort, () => selection.rememberModel(start.model, start.effort), start.turn)
  }, [start, send, selection])

  async function branch(id: string, text: string) {
    if (!model || pending || saving || !text.trim()) return
    setBranching(true)
    setBranchError('')
    try {
      await onBranch(id, text.trim(), model, effort, edit?.files.length ? edit.files : undefined)
      setEdit(null)
    } catch (failure) {
      setBranchError(failure instanceof Error ? failure.message : 'Could not create a new chat.')
    } finally {
      setBranching(false)
    }
  }

  function submit(exchange?: Exchange) {
    const saved = exchange ?? (attachments.length ? undefined : savedRetryForDraft())
    if (saved?.model && saved.model !== model) {
      void branch(saved.id, saved.question)
      return
    }
    setBranchError('')
    followLatest.current = true
    void send(model, effort, () => {
      selection.rememberModel(model, effort)
      setDraftModel(null)
      setDraftEffort('')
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

  const isNewChat = exchanges.length === 0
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
        onRetry={canAct && model ? submit : undefined}
        onRegenerate={canAct && model ? exchange => void branch(exchange.id, exchange.question) : undefined}
        onOpenSource={window.openChatSource}
        onScroll={event => {
          const log = event.currentTarget
          followLatest.current = log.scrollHeight - log.clientHeight - log.scrollTop <= 2
        }}
      />
      <ChatComposer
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
        model={model}
        effort={effort}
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
        onModelChange={value => {
          if (value !== model) setDraftEffort('')
          setDraftModel(value)
        }}
        onEffortChange={value => { setDraftModel(model); setDraftEffort(value) }}
        onSend={() => edit ? void branch(edit.id, edit.text) : submit()}
        onStop={() => {
          void stop()
          input.current?.focus()
        }}
        onRetrySave={retrySave}
      />
    </main>
  )
}
