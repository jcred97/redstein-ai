import { useLayoutEffect, useRef, useState } from 'react'
import type { Project } from '../bridge/projects'
import { CodingComposer } from '../coding/CodingComposer'
import { useCodingSession } from '../coding/useCodingSession'
import { ChatTranscript } from '../chat/transcript/ChatTranscript'
import { ProjectDialog } from '../projects/ProjectList'
import { useCodingProjects } from '../coding/useCodingProjects'
import { CodingProjectPicker } from '../coding/CodingProjectPicker'
import { CodingSidebar } from '../coding/CodingSidebar'
import '../coding/Coding.css'

type CodingScreenProps = { active: boolean; sidebarOpen: boolean }

export function CodingScreen({ active, sidebarOpen }: CodingScreenProps) {
  const projects = useCodingProjects(active)
  const [chat, setChat] = useState<{ id: string; projectId: string | null }>(() => ({
    id: crypto.randomUUID(), projectId: null,
  }))
  return <CodingChat key={chat.id} chatId={chat.id} active={active} sidebarOpen={sidebarOpen}
    initialProjectId={chat.projectId} projectList={projects}
    onNewChat={projectId => setChat({ id: crypto.randomUUID(), projectId })} />
}

type CodingChatProps = CodingScreenProps & {
  chatId: string
  initialProjectId: string | null
  projectList: ReturnType<typeof useCodingProjects>
  onNewChat: (projectId: string | null) => void
}

function CodingChat({ chatId, active, sidebarOpen, initialProjectId, projectList, onNewChat }: CodingChatProps) {
  const { projects, loading, error, retry, createProject, renameProject } = projectList
  const [action, setAction] = useState<{ kind: 'create' } | { kind: 'edit'; project: Project } | null>(null)
  const [projectId, selectProject] = useState(initialProjectId)
  const selected = projects.find(project => project.id === projectId)
  const session = useCodingSession(chatId, selected?.id)
  const { busy, bound, exchanges, pending } = session
  const transcript = useRef<HTMLDivElement>(null)
  const followLatest = useRef(true)
  useLayoutEffect(() => {
    const log = transcript.current
    if (log && followLatest.current) log.scrollTop = log.scrollHeight
  }, [active, exchanges, pending])

  if (!active) return null
  const openCreate = () => setAction({ kind: 'create' })

  function startChat(nextProjectId: string | null) {
    if (busy) return
    if (session.question && !window.confirm('Discard your Coding draft and start a new chat?')) return
    onNewChat(nextProjectId)
  }

  return (
    <div className="coding-layout">
      <CodingSidebar open={sidebarOpen} busy={busy} bound={bound} projects={projects} loading={loading} error={error}
        selectedId={selected?.id ?? null} onSelect={selectProject} onNewChat={startChat}
        onRetry={retry} onCreate={openCreate} onSettings={project => setAction({ kind: 'edit', project })} />
      {action && <ProjectDialog action={action} close={() => setAction(null)} confirm={async name => {
        if (action.kind === 'edit') await renameProject(action.project.id, name)
        else selectProject((await createProject(name)).id)
      }} />}
      <main className="coding-screen" aria-label="Coding">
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
        <ChatTranscript chatId={chatId} ref={transcript} exchanges={exchanges} pending={pending}
          onScroll={event => {
            const log = event.currentTarget
            followLatest.current = log.scrollHeight - log.clientHeight - log.scrollTop <= 2
          }} onOpenSource={window.openChatSource} />
        <div className="coding-composer">
          <div className="coding-project-bar">
            <CodingProjectPicker disabled={busy || bound} projects={projects} selected={selected}
              loading={loading} error={error} onRetry={retry}
              onSelect={selectProject} onCreate={openCreate} />
          </div>
          <CodingComposer session={session} hasProject={!!selected} />
        </div>
      </main>
    </div>
  )
}
