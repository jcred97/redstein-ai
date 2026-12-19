import { useState } from 'react'
import type { Project } from '../bridge/projects'
import { DraftComposer } from '../chat/composer/ChatComposer'
import { ChatTranscript } from '../chat/transcript/ChatTranscript'
import { ProjectDialog } from '../projects/ProjectList'
import { useCodingProjects } from '../coding/useCodingProjects'
import { CodingProjectPicker } from '../coding/CodingProjectPicker'
import { CodingSidebar } from '../coding/CodingSidebar'
import '../coding/Coding.css'

function newDraft(projectId: string | null) {
  return { id: crypto.randomUUID(), projectId, text: '' }
}

export function CodingScreen({ active, sidebarOpen }: { active: boolean; sidebarOpen: boolean }) {
  const { projects, loading, error, retry, createProject, renameProject } = useCodingProjects(active)
  const [action, setAction] = useState<{ kind: 'create' } | { kind: 'edit'; project: Project } | null>(null)
  const [draft, setDraft] = useState(() => newDraft(null))
  if (!active) return null

  const selected = projects.find(project => project.id === draft.projectId)
  const openCreate = () => setAction({ kind: 'create' })
  function selectProject(projectId: string) {
    setDraft(current => ({ ...current, projectId }))
  }

  function startChat(projectId: string | null) {
    if (draft.text && !window.confirm('Discard your Coding draft and start a new chat?')) return
    setDraft(newDraft(projectId))
  }

  return (
    <div className="coding-layout">
      <CodingSidebar open={sidebarOpen} projects={projects} loading={loading} error={error}
        selectedId={selected?.id ?? null} onSelect={selectProject} onNewChat={startChat}
        onRetry={retry} onCreate={openCreate} onSettings={project => setAction({ kind: 'edit', project })} />
      {action && <ProjectDialog action={action} close={() => setAction(null)} confirm={async name => {
        if (action.kind === 'edit') await renameProject(action.project.id, name)
        else selectProject((await createProject(name)).id)
      }} />}
      <main className="coding-screen" aria-labelledby="coding-title">
        <div className="coding-greeting">
          <svg aria-hidden="true" width="48" height="48" viewBox="0 0 48 48" fill="none"
            stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4" y="7" width="40" height="34" rx="9" />
            <path d="m14 18 6 6-6 6M25 30h9" />
          </svg>
          <h1 id="coding-title">What should we build?</h1>
        </div>
        <ChatTranscript chatId={draft.id} exchanges={[]} onOpenSource={window.openChatSource} />
        <div key={draft.id} className="coding-composer">
          <div className="coding-project-bar">
            <CodingProjectPicker projects={projects} selected={selected}
              loading={loading} error={error} onRetry={retry}
              onSelect={selectProject} onCreate={openCreate} />
          </div>
          <DraftComposer value={draft.text} onChange={text => setDraft(current => ({ ...current, text }))} />
        </div>
      </main>
    </div>
  )
}
