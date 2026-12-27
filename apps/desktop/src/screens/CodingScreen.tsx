import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { ChatSummary } from '../bridge/chat'
import { isLlama, isOllama } from '../chat/models/localConnections'
import { ExportChatDialog, type ExportTarget } from '../chat/history/ExportChatDialog'
import { useCodingHistory, type CodingChat } from '../coding/useCodingHistory'
import type { Project } from '../bridge/projects'
import { CodingComposer } from '../coding/CodingComposer'
import { useCodingSession } from '../coding/useCodingSession'
import { ChatTranscript } from '../chat/transcript/ChatTranscript'
import { useCodingProjects } from '../coding/useCodingProjects'
import { CodingProjectPicker } from '../coding/CodingProjectPicker'
import { EditCodingProject } from '../coding/EditCodingProject'
import { CodingSidebar } from '../coding/CodingSidebar'
import { CodingPanes } from '../coding/CodingPanes'
import { CodingFileExplorer } from '../coding/CodingFileExplorer'
import '../coding/Coding.css'

type CodingScreenProps = { active: boolean; sidebarOpen: boolean; movedChat?: ChatSummary }

export function CodingScreen({ active, sidebarOpen, movedChat }: CodingScreenProps) {
  const projectList = useCodingProjects(active)
  const { projects, loading, error, retry, applyProject, forgetProject } = projectList
  const history = useCodingHistory(active, movedChat)
  const { current, retained, selectProject } = history
  const project = projects.find(item => item.id === current.projectId)
  const [filesProject, setFilesProject] = useState<string | null>(null)
  const filesOpen = active && filesProject === project?.id
  const filesButton = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (!filesOpen) setFilesProject(null)
  }, [filesOpen])
  function closeFiles() {
    setFilesProject(null)
    filesButton.current?.focus()
  }
  const canBrowse = project && !isOllama(current.saved?.connection)
  const filesToggle = canBrowse && (
    <button type="button" className="coding-files-toggle" ref={filesButton}
      aria-expanded={filesOpen} aria-controls={filesOpen ? 'coding-file-explorer' : undefined}
      onClick={() => setFilesProject(filesOpen ? null : project.id)}>
      <svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" aria-hidden="true">
        <rect x="1.5" y="2.5" width="15" height="13" rx="2" />
        <path d="M11.5 3v12" />
      </svg>
      Files
    </button>
  )
  const [action, setAction] = useState<{ kind: 'create' } | { kind: 'edit' | 'remove'; project: Project } | null>(null)
  const openCreate = () => setAction({ kind: 'create' })
  const openSettings = (project: Project) => setAction({ kind: 'edit', project })
  const sessions = Object.entries(retained).filter(([id]) => id !== current.id)
    .map(([id, status]) => ({ id, projectId: status.projectId }))

  return (
    <div className="coding-layout" hidden={!active} onKeyDown={event => {
      if (filesOpen && event.key === 'Escape' && !event.defaultPrevented && !action &&
        !event.currentTarget.querySelector('dialog[open], [aria-expanded="true"][aria-haspopup]')) closeFiles()
    }}>
      <CodingPanes active={active} sidebarOpen={sidebarOpen} filesOpen={filesOpen}
        sidebar={
          <CodingSidebar open={sidebarOpen} history={history}
            busy={!!retained[current.id]?.busy} bound={!!current.saved || !!history.summary}
            projects={projects} loading={loading} error={error} selectedId={current.projectId}
            onSelect={selectProject} onNewChat={history.start} onRetry={retry}
            onCreate={openCreate} onSettings={openSettings} onOrganize={projectList.organize}
            onRemove={project => setAction({ kind: 'remove', project })} />
        }
        explorer={canBrowse && <CodingFileExplorer key={project.id} project={project} open={filesOpen}
          onClose={closeFiles}
          canAttach={!retained[current.id]?.busy && !history.updating && !history.opening}
          onAttach={(source, paths) => history.draftFiles.attach(current, source, paths)} />}>
        {[...sessions, current].map(chat => (
          <Conversation key={chat.id} chat={chat} active={active && chat.id === current.id}
            filesToggle={filesToggle} openFiles={() => setFilesProject(chat.projectId)}
            history={history} projectList={projectList} onCreate={openCreate} />
        ))}
      </CodingPanes>
      {active && action?.kind === 'create' && <EditCodingProject close={() => setAction(null)}
        onSaved={created => {
          applyProject(created)
          history.startInNewProject(created.id)
        }} />}
      {active && action && action.kind !== 'create' && <EditCodingProject key={action.project.id} project={action.project}
        removeOnly={action.kind === 'remove'}
        protectedProject={Object.values(retained).some(status => status.projectId === action.project.id)}
        onSaved={(updated, sources) => {
          applyProject(updated)
          if (sources) history.draftFiles.keepSources(updated.id, sources)
        }} onRemoved={id => {
          forgetProject(id)
          if (current.projectId === id) selectProject(null)
        }} close={() => setAction(null)} />}
    </div>
  )
}

type ConversationProps = {
  filesToggle: ReactNode
  openFiles: () => void
  active: boolean
  chat: CodingChat
  history: ReturnType<typeof useCodingHistory>
  projectList: ReturnType<typeof useCodingProjects>
  onCreate: () => void
}

function Conversation({ chat, active, history, projectList, onCreate, filesToggle, openFiles }: ConversationProps) {
  const { projects, loading, error, retry } = projectList
  const selected = projects.find(project => project.id === chat.projectId)
  const sendProjectId = history.updating === chat.id ? undefined : selected?.id
  const files = history.draftFiles.filesFor(chat)
  const clearFiles = () => history.draftFiles.clear(chat.id)
  const session = useCodingSession(chat, active, sendProjectId, history.saved, history.updateStatus, files, clearFiles)
  const [target, setTarget] = useState<ExportTarget | null>(null)
  useLayoutEffect(() => { if (!active) setTarget(null) }, [active])
  const summary = history.summary
  const { busy, bound, exchanges, pending, loadingModel } = session
  const transcript = useRef<HTMLDivElement>(null)
  const followLatest = useRef(true)
  useLayoutEffect(() => {
    const log = transcript.current
    if (log && followLatest.current) log.scrollTop = log.scrollHeight
  }, [active, exchanges, pending, loadingModel])

  if (!active) return null
  return (
    <main className={exchanges.length || loadingModel ? 'coding-screen chat-column' : 'coding-screen chat-column new-chat-screen'} aria-label="Coding">
      {(summary || filesToggle) && (
        <header className="conversation-header">
          {summary && (
            <>
              <h1 title={summary.title}>{summary.title}</h1>
              <button type="button" disabled={busy || !!history.updating}
                onClick={() => void history.toggleArchive(summary)}>
                {summary.archived ? 'Unarchive chat' : 'Archive chat'}
              </button>
              <button type="button" disabled={busy} onClick={() => setTarget({ chat: summary, workspace: 'coding' })}>
                Export chat
              </button>
            </>
          )}
          {filesToggle}
        </header>
      )}
      {target && <ExportChatDialog target={target} onClose={() => setTarget(null)} />}
      {!exchanges.length && !loadingModel && (
        <div className="coding-greeting">
          <svg aria-hidden="true" width="48" height="48" viewBox="0 0 48 48" fill="none"
            stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4" y="7" width="40" height="34" rx="9" />
            <path d="m14 18 6 6-6 6M25 30h9" />
          </svg>
          <h1>What should we build?</h1>
        </div>
      )}
      <ChatTranscript chatId={chat.id} ref={transcript} exchanges={exchanges} pending={pending}
        loadingQuestion={loadingModel ? session.question.trim() : undefined}
        llamaChat={isLlama(session.lockedConnection)}
        onExport={reply => setTarget({ reply, workspace: 'coding' })}
        onScroll={event => {
          const log = event.currentTarget
          followLatest.current = log.scrollHeight - log.clientHeight - log.scrollTop <= 2
        }} onOpenSource={window.openChatSource} />
      {isOllama(session.lockedConnection) ? (
        <p className="composer-notices" role="status">This saved chat is read-only. Start a new chat to send messages.</p>
      ) : <div className="coding-composer">
        <CodingComposer session={session} projectId={selected?.id} files={files}
          removeFile={file => history.draftFiles.remove(chat, file)}
          openFiles={openFiles} clearFiles={clearFiles}>
          <CodingProjectPicker disabled={busy || bound} projects={projects} selected={selected}
            loading={loading} error={error} onRetry={retry}
            onSelect={history.selectProject} onCreate={onCreate} />
        </CodingComposer>
      </div>}
    </main>
  )
}
