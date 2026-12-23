import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Attachment } from '../bridge/attachments'
import type { ChatChanges, ChatMetadata, ChatSummary, Exchange } from '../bridge/chat'
import type { Project } from '../bridge/projects'
import { CanvasPanel } from '../canvas/CanvasPanel'
import { useProjectCanvas } from '../canvas/useProjectCanvas'
import { useChatModel } from '../chat/models/useChatModel'
import { isLlama, isUncensored } from '../chat/models/localConnections'
import type { ApiChoice } from '../chat/models/useChatBinding'
import { useReplyStatistics } from '../chat/session/useReplyStatistics'
import type { SavedTurn } from '../chat/session/useChatSession'
import { ChatHistory } from '../chat/history/ChatHistory'
import { ChatPanes } from '../chat/history/ChatPanes'
import { ChatActions } from '../chat/history/ChatActions'
import { ExportChatDialog, type ExportTarget } from '../chat/history/ExportChatDialog'
import { ProjectContextBar } from '../projects/ProjectContextBar'
import { ProjectDialog, ProjectList } from '../projects/ProjectList'
import type { ComposerSelectorsProps } from '../chat/composer/ComposerSelectors'
import { MoveToCodingDialog } from '../chat/history/MoveToCodingDialog'
import { RenameChatDialog } from '../chat/history/RenameChatDialog'
import { DeleteChatDialog } from '../chat/history/DeleteChatDialog'
import { ChatSession, type SessionStatus } from '../chat/session/ChatSession'
import './ChatScreen.css'

function byProjectName(a: Project, b: Project) {
  return a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
}

export function ChatScreen({ active, sidebarOpen, onWorkspaceChange, onMovedToCoding }: {
  sidebarOpen: boolean
  onMovedToCoding?: (chat: ChatSummary) => void
  active: boolean
  onWorkspaceChange: ComposerSelectorsProps['onWorkspaceChange']
}) {
  const selection = useChatModel(active)
  const canvas = useProjectCanvas()

  const [current, setCurrent] = useState<ChatMetadata & { id: string; exchanges: Exchange[] }>(
    () => ({ id: crypto.randomUUID(), exchanges: [] })
  )
  const [retained, setRetained] = useState<Record<string, SessionStatus>>({})
  const [historyError, setHistoryError] = useState('')
  const navigation = useRef(0)
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [projectId, setProjectId] = useState<string | null>(null)
  const [projectTarget, setProjectTarget] = useState<'composer' | { chatId: string } | null>(null)
  const projectChangesDuringLoad = useRef<Set<string> | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [move, setMove] = useState<ChatSummary | null>(null)
  const [rename, setRename] = useState<ChatSummary | null>(null)
  const [exportTarget, setExportTarget] = useState<ExportTarget | null>(null)
  const [renameError, setRenameError] = useState('')
  const [updating, setUpdating] = useState(false)
  const historyRevision = useRef(0)
  const replyStatistics = useReplyStatistics()
  const deletedChats = useRef(new Set<string>())
  const titleRequests = useRef(new Set<string>())

  useLayoutEffect(() => {
    if (!active) {
      navigation.current++
      setExportTarget(null)
      setMove(null)
    }
  }, [active])

  useEffect(() => {
    if (!active) return
    const changed = new Set<string>()
    projectChangesDuringLoad.current = changed
    window.desktopChats.projects().catch(() => ({ error: 'Could not load projects.' })).then(result => {
      if (projectChangesDuringLoad.current !== changed) return
      projectChangesDuringLoad.current = null
      if ('error' in result) {
        setHistoryError(result.error)
        return
      }
      const untouched = result.projects.filter(project => !changed.has(project.id))
      setProjects(current => [
        ...untouched,
        ...current.filter(project => changed.has(project.id)),
      ].sort(byProjectName))
    })
    return () => { projectChangesDuringLoad.current = null }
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
    const options = {
      connection: turn.connection,
      ...(turn.mode && { mode: turn.mode }),
      ...(turn.effort && { effort: turn.effort }),
      ...(turn.previousTurnId && { previousTurnId: turn.previousTurnId }),
      ...(turn.accountKey && { accountKey: turn.accountKey }),
    }
    const result = await window.desktopChats.save(
      turn.chatId, turn.id, turn.question, turn.reply, turn.model, turn.files, draftProject,
      ...(turn.connection !== 'openai-api' || turn.effort || turn.previousTurnId || turn.accountKey ? [options] : [])
    )
    if ('error' in result) throw new Error(result.error)
    if (turn.files && result.attachments?.length !== turn.files.length) {
      throw new Error('Attachments were not saved. Restart the local API and try again.')
    }
    replyStatistics.remember(turn.chatId, turn.id, turn.statistics)
    const historyChanged = revision !== historyRevision.current
    historyRevision.current++
    setChats(current => {
      const existing = current.find(chat => chat.id === turn.chatId)
      const summary = {
        ...existing,
        id: turn.chatId,
        connection: turn.connection,
        provider: result.provider,
        localOnly: result.localOnly ?? existing?.localOnly,
        mode: result.mode,
        projectId: existing ? existing.projectId : result.projectId,
        title: historyChanged && existing ? existing.title : result.title,
        updatedAt: result.updatedAt ?? existing?.updatedAt,
      }
      return [summary, ...current.filter(chat => chat.id !== turn.chatId)]
    })
    if (turn.connection === 'openai-api' && turn.completed && result.needs_title && !titleRequests.current.has(turn.chatId)) {
      titleRequests.current.add(turn.chatId)
      void window.desktopChats.generateTitle(turn.chatId, turn.id).then(response => {
        if ('error' in response || !titleRequests.current.has(turn.chatId)) return
        historyRevision.current++
        setChats(current => current.map(chat => chat.id === turn.chatId ? { ...chat, title: response.title } : chat))
      }).catch(() => {}).finally(() => titleRequests.current.delete(turn.chatId))
    }
    return { questionAt: result.questionAt, replyAt: result.replyAt }
  }, [replyStatistics])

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
      id !== current.id && !retained[id].provisionalTitle && retained[id].projectId === target)
    openDraft(draft)
  }

  function selectProject(id: string | null) {
    setProjectId(id)
    resumeProjectDraft(id)
  }

  async function createProject(name: string, target: typeof projectTarget = null) {
    const result = await window.desktopChats.createProject(name)
    if ('error' in result) throw new Error(result.error)
    projectChangesDuringLoad.current?.add(result.id)
    setProjects(previous => [...previous.filter(project => project.id !== result.id), result].sort(byProjectName))
    if (target === 'composer') await assignProject(result.id)
    else if (target) await updateChat(target.chatId, { projectId: result.id })
    else selectProject(result.id)
  }

  async function assignProject(destination: string | null) {
    navigation.current++
    if (destination === 'new') {
      setProjectTarget('composer')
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
    projectChangesDuringLoad.current?.add(id)
    setProjects(previous => previous.map(project => project.id === id ? result : project).sort(byProjectName))
  }

  async function deleteProject(id: string) {
    if (canvas.panels[id]?.dirty) throw new Error('Save or discard your Canvas changes before deleting this project.')
    const result = await window.desktopChats.deleteProject(id)
    if ('error' in result) throw new Error(result.error)
    if (!result.deleted) throw new Error('Could not delete this project.')
    canvas.close(id)
    projectChangesDuringLoad.current?.add(id)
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
      const summary = chats.find(chat => chat.id === id)
      if (isLlama(summary?.connection) || summary?.provider === 'llama.cpp' || isLlama(result.connection) ||
          result.provider === 'llama.cpp' || result.exchanges.some(turn => isLlama(turn.connection))) {
        const model = result.exchanges.at(-1)?.model
        if (!isLlama(result.connection) || result.provider !== 'llama.cpp' || result.mode !== 'chat' ||
            result.accountKey || !model || result.model !== model || typeof result.localOnly !== 'boolean' ||
            (isUncensored(result.connection) && !result.localOnly) ||
            (summary && (summary.connection !== result.connection || summary.provider !== result.provider ||
              summary.mode !== result.mode || summary.accountKey ||
              (summary.localOnly !== undefined && summary.localOnly !== result.localOnly))) ||
            result.exchanges.some(turn => turn.model !== model || turn.connection !== result.connection)) {
          throw new Error('Could not verify this llama.cpp conversation. Refresh the list and try again.')
        }
      }
      const exchanges = replyStatistics.restore(id, result.exchanges)
      setCurrent({
        id, exchanges, localOnly: result.localOnly, accountKey: result.accountKey,
        connection: result.connection ?? summary?.connection, mode: result.mode ?? summary?.mode,
      })
    } catch (failure) {
      if (revision === navigation.current) {
        setHistoryError(failure instanceof Error ? failure.message : 'Could not open this chat.')
      }
    }
  }

  async function branchChat(turnId: string, question: string, request: ApiChoice, files?: Attachment[]) {
    const { model } = request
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
      provisionalTitle: exchanges[0].question, start: { exchanges, turn, request },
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

  function removeChat(id: string) {
    historyRevision.current++
    replyStatistics.remove(id)
    deletedChats.current.add(id)
    setChats(current => current.filter(item => item.id !== id))
    updateSession(id, null)
    if (id === current.id) resumeProjectDraft(projectId)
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
      removeChat(id)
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
    const title = session.provisionalTitle ?? session.draftTitle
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
    onNewProject: (chatId: string) => {
      navigation.current++
      setProjectTarget({ chatId })
    },
    onMoveToCoding: (chat: ChatSummary) => {
      navigation.current++
      setMove(chat)
    },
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
    <ChatPanes active={active} sidebarOpen={sidebarOpen} canvasOpen={!!activeProject && !!canvas.panels[activeProject]?.visible}>
      {active && <ChatHistory key={projectId} projectId={projectId}
        projectList={<ProjectList {...projectList} disabled={deleting || updating} />}
        chats={recents} selectedId={selected?.id ?? null}
        busyIds={busyIds} protectedIds={protectedIds} disabled={deleting || updating}
        onNew={openDraft} onOpen={openChat} {...actions} />}
      {active && move && <MoveToCodingDialog chat={move} protectedChat={!!retained[move.id]}
        onCancel={() => setMove(null)} onMoved={chat => {
          setMove(null)
          removeChat(chat.id)
          onMovedToCoding?.(chat)
        }} />}
      {active && exportTarget && <ExportChatDialog target={exportTarget} onClose={() => setExportTarget(null)} />}
      {active && projectTarget && <ProjectDialog action={{ kind: 'create' }}
        close={() => setProjectTarget(null)} confirm={name => createProject(name, projectTarget)} />}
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
            ProjectContextBar={ProjectContextBar}
            project={project} selection={selection}
            keepDraftProject={id === current.id && !isSaved && assigned !== projectId}
            insertRef={active && id === current.id ? canvas.insert : null}
            canvasOpen={!!panel?.visible}
            onCanvas={() => project && canvas.open(project.id)}
            onDocument={project && !panel?.dirty ? markdown => canvas.openDocument(project.id, markdown) : undefined}
            onReplyCanvas={project && !panel?.dirty ? reply => canvas.open(project.id, reply) : undefined}
            onExportReply={reply => setExportTarget({ reply })}
            selectors={{
              projects, projectId: assigned ?? null, moving: isSaved,
              disabled: deleting || updating, onWorkspaceChange, onProjectChange: assignProject,
            }}
            start={start} onBranch={branchChat}
            initialLocalOnly={id === current.id && current.localOnly}
            initialAccountKey={id === current.id ? current.accountKey : undefined}
            initialConnection={id === current.id ? current.connection : undefined}
            initialMode={id === current.id ? current.mode : undefined}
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
          <div key={project.id} id={visible ? 'chat-canvas' : undefined} className="canvas-dock" hidden={!visible}>
            <CanvasPanel visible={visible} project={project} seed={panel.seed}
              onHide={() => canvas.open(project.id)}
              onClose={() => canvas.close(project.id)} onDirtyChange={panel.onDirtyChange}
              canInsert={visible && (!selected?.connection || selected.connection === 'openai-api') && !currentSession?.replying && !currentSession?.saving && !updating && !deleting}
              onInsert={text => canvas.insertText(project.id, text)} />
          </div>
        )
      })}
    </ChatPanes>
  )
}
