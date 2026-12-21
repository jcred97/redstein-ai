import { useLayoutEffect, useRef, useState } from 'react'
import type { ChatSummary } from '../bridge/chat'
import { ExportChatDialog, type ExportTarget } from '../chat/history/ExportChatDialog'
import { useCodingHistory, type CodingChat } from '../coding/useCodingHistory'
import type { Project } from '../bridge/projects'
import { CodingComposer } from '../coding/CodingComposer'
import { useCodingSession } from '../coding/useCodingSession'
import { ChatTranscript } from '../chat/transcript/ChatTranscript'
import { ProjectDialog } from '../projects/ProjectList'
import { useCodingProjects } from '../coding/useCodingProjects'
import { CodingProjectPicker } from '../coding/CodingProjectPicker'
import { EditCodingProject } from '../coding/EditCodingProject'
import { CodingSidebar } from '../coding/CodingSidebar'
import '../coding/Coding.css'

type CodingScreenProps = { active: boolean; sidebarOpen: boolean; movedChat?: ChatSummary }

export function CodingScreen({ active, sidebarOpen, movedChat }: CodingScreenProps) {
  const projectList = useCodingProjects(active)
  const { projects, loading, error, retry, createProject, applyProject, forgetProject } = projectList
  const history = useCodingHistory(active, movedChat)
  const { current, retained, selectProject } = history
  const [action, setAction] = useState<{ kind: 'create' } | { kind: 'edit' | 'remove'; project: Project } | null>(null)
  const openCreate = () => setAction({ kind: 'create' })
  const openSettings = (project: Project) => setAction({ kind: 'edit', project })
  const sessions = Object.entries(retained).filter(([id]) => id !== current.id)
    .map(([id, status]) => ({ id, projectId: status.projectId }))

  return (
    <div className="coding-layout" hidden={!active}>
      {active && <CodingSidebar open={sidebarOpen} history={history}
        busy={!!retained[current.id]?.busy} bound={!!current.saved || !!history.summary}
        projects={projects} loading={loading} error={error} selectedId={current.projectId}
        onSelect={selectProject} onNewChat={history.start} onRetry={retry}
        onCreate={openCreate} onSettings={openSettings} onOrganize={projectList.organize}
        onRemove={project => setAction({ kind: 'remove', project })} />}
      {active && action?.kind === 'create' && <ProjectDialog action={action} close={() => setAction(null)} confirm={async name => {
        selectProject((await createProject(name)).id)
      }} />}
      {active && action && action.kind !== 'create' && <EditCodingProject key={action.project.id} project={action.project}
        removeOnly={action.kind === 'remove'}
        protectedProject={Object.values(retained).some(status => status.projectId === action.project.id)}
        onSaved={applyProject} onRemoved={id => {
          forgetProject(id)
          if (current.projectId === id) selectProject(null)
        }} close={() => setAction(null)} />}
      {[...sessions, current].map(chat => (
        <Conversation key={chat.id} chat={chat} active={active && chat.id === current.id}
          history={history} projectList={projectList} onCreate={openCreate} onSettings={openSettings} />
      ))}
    </div>
  )
}

type ConversationProps = {
  active: boolean
  chat: CodingChat
  history: ReturnType<typeof useCodingHistory>
  projectList: ReturnType<typeof useCodingProjects>
  onCreate: () => void
  onSettings: (project: Project) => void
}

function Conversation({ chat, active, history, projectList, onCreate, onSettings }: ConversationProps) {
  const { projects, loading, error, retry } = projectList
  const selected = projects.find(project => project.id === chat.projectId)
  const session = useCodingSession(chat, active, selected?.id, history.saved, history.updateStatus)
  const [target, setTarget] = useState<ExportTarget | null>(null)
  useLayoutEffect(() => { if (!active) setTarget(null) }, [active])
  const summary = history.summary
  const { busy, bound, exchanges, pending } = session
  const transcript = useRef<HTMLDivElement>(null)
  const followLatest = useRef(true)
  useLayoutEffect(() => {
    const log = transcript.current
    if (log && followLatest.current) log.scrollTop = log.scrollHeight
  }, [active, exchanges, pending])

  if (!active) return null
  return (
    <main className={exchanges.length ? 'coding-screen chat-column' : 'coding-screen chat-column new-chat-screen'} aria-label="Coding">
      {summary && (
        <header className="conversation-header">
          <h1 title={summary.title}>{summary.title}</h1>
          <button type="button" disabled={busy || !!history.updating}
            onClick={() => void history.toggleArchive(summary)}>
            {summary.archived ? 'Unarchive chat' : 'Archive chat'}
          </button>
          <button type="button" disabled={busy} onClick={() => setTarget({ chat: summary, workspace: 'coding' })}>
            Export chat
          </button>
        </header>
      )}
      {target && <ExportChatDialog target={target} onClose={() => setTarget(null)} />}
      {!exchanges.length && (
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
        onExport={reply => setTarget({ reply, workspace: 'coding' })}
        onScroll={event => {
          const log = event.currentTarget
          followLatest.current = log.scrollHeight - log.clientHeight - log.scrollTop <= 2
        }} onOpenSource={window.openChatSource} />
      <div className="coding-composer">
        <div className="coding-project-bar">
          <CodingProjectPicker disabled={busy || bound} projects={projects} selected={selected}
            loading={loading} error={error} onRetry={retry}
            onSelect={history.selectProject} onCreate={onCreate} />
          {selected && <button type="button" className="repository-trigger" aria-haspopup="dialog"
            title={`Edit source folders for ${selected.name}`} onClick={() => onSettings(selected)}>
            Repository
          </button>}
        </div>
        <CodingComposer session={session} hasProject={!!selected} />
      </div>
    </main>
  )
}
