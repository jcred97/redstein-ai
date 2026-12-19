import { useState } from 'react'
import { ProjectDialog } from '../projects/ProjectList'
import { useCodingProjects } from '../coding/useCodingProjects'
import { CodingProjectPicker } from '../coding/CodingProjectPicker'
import { CodingSidebar } from '../coding/CodingSidebar'
import '../coding/Coding.css'

function newDraft(projectId: string | null) {
  return { id: crypto.randomUUID(), projectId }
}

export function CodingScreen({ active, sidebarOpen }: { active: boolean; sidebarOpen: boolean }) {
  const { projects, loading, error, retry, createProject } = useCodingProjects(active)
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState(() => newDraft(null))
  if (!active) return null

  const selected = projects.find(project => project.id === draft.projectId)
  function selectProject(projectId: string) {
    setDraft(current => ({ ...current, projectId }))
  }

  return (
    <div className="coding-layout">
      <CodingSidebar open={sidebarOpen} projects={projects} loading={loading} error={error}
        selectedId={selected?.id ?? null} onSelect={selectProject} onNewChat={id => setDraft(newDraft(id))}
        onRetry={retry} onCreate={() => setCreating(true)} />
      {creating && <ProjectDialog action={{ kind: 'create' }} close={() => setCreating(false)}
        confirm={async name => selectProject((await createProject(name)).id)} />}
      <main className="coding-screen" aria-labelledby="coding-title">
        <div className="coding-greeting">
          <svg aria-hidden="true" width="48" height="48" viewBox="0 0 48 48" fill="none"
            stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="4" y="7" width="40" height="34" rx="9" />
            <path d="m14 18 6 6-6 6M25 30h9" />
          </svg>
          <h1 id="coding-title">What should we build?</h1>
        </div>
        <CodingProjectPicker key={draft.id} projects={projects} selected={selected}
          loading={loading} error={error} onRetry={retry}
          onSelect={selectProject} onCreate={() => setCreating(true)} />
      </main>
    </div>
  )
}
