import type { Project } from '../../bridge/projects'
import './ComposerSelectors.css'

export type ComposerSelectorsProps = {
  projects: Project[]
  projectId: string | null
  onProjectChange: (id: string | null) => void
  onWorkspaceChange: (id: 'chat' | 'coding' | 'finance') => void
  disabled: boolean
  moving: boolean
}

export function ComposerSelectors({
  projects, projectId, onProjectChange, onWorkspaceChange, disabled, moving,
}: ComposerSelectorsProps) {
  const selected = projects.find(project => project.id === projectId)
  const projectHint = moving ? 'Move this chat to a project.' : 'Choose where to save this chat.'

  return (
    <div className="composer-selectors">
      <label>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none"
          stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
          <rect x="2" y="2" width="6" height="6" rx="1.5" />
          <rect x="12" y="2" width="6" height="6" rx="1.5" />
          <rect x="2" y="12" width="6" height="6" rx="1.5" />
          <rect x="12" y="12" width="6" height="6" rx="1.5" />
        </svg>
        <select aria-label="Workspace" title="Switch workspace" value="chat" disabled={disabled}
          onChange={event => {
            const workspace = event.target.value
            if (workspace === 'chat' || workspace === 'coding' || workspace === 'finance') onWorkspaceChange(workspace)
          }}>
          <option value="chat">Ask Redstein</option>
          <option value="coding">Coding</option>
          <option value="finance">Finance</option>
        </select>
      </label>
      <label>
        <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none"
          stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round">
          <path d="M2 5a2 2 0 0 1 2-2h4l2 2h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 8h16" />
        </svg>
        <select aria-label="Project" aria-description={projectHint}
          title={selected ? `${selected.name}\n${projectHint}` : projectHint}
          value={projectId ?? ''} disabled={disabled}
          onChange={event => onProjectChange(event.target.value || null)}>
          <option value="">No project</option>
          {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
          <option value="new">+ New project…</option>
        </select>
      </label>
    </div>
  )
}
