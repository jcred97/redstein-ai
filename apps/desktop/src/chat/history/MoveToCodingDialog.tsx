import { useEffect, useState } from 'react'
import type { ChatSummary } from '../../bridge/chat'
import type { Project } from '../../bridge/projects'
import { Dialog } from '../../shared/ui/Dialog'
import './MoveToCodingDialog.css'

type MoveProps = {
  chat: ChatSummary
  protectedChat: boolean
  onCancel: () => void
  onMoved: (chat: ChatSummary) => void
}

export function MoveToCodingDialog({ chat, protectedChat, onCancel, onMoved }: MoveProps) {
  const [projects, setProjects] = useState<Project[]>()
  const [destination, setDestination] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const creating = destination === 'new'
  const length = Array.from(name.trim()).length
  const valid = creating ? length > 0 && length <= 80 : projects?.some(project => project.id === destination)

  useEffect(() => {
    if (protectedChat) return
    let cancelled = false
    window.desktopChats.projects('coding').catch(() => ({ error: 'Could not load Coding projects.' })).then(result => {
      if (cancelled) return
      if ('error' in result) setError(result.error)
      else setProjects(result.projects)
    })
    return () => { cancelled = true }
  }, [protectedChat])

  async function confirm() {
    if (!valid || protectedChat || busy) return
    setBusy(true)
    setError('')
    try {
      if (creating) {
        const result = await window.desktopChats.createProject(name.trim(), 'coding')
        if ('error' in result) throw new Error(result.error)
        setProjects(previous => [...previous ?? [], result])
        setDestination(result.id)
        setName('')
        return
      }
      const result = await window.desktopChats.moveToCoding(chat.id, destination)
      if ('error' in result) throw new Error(result.error)
      onMoved(result)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not update Coding. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog className="name-dialog move-to-coding" aria-labelledby="move-heading"
      aria-describedby="move-detail" busy={busy} onCancel={onCancel}>
      <h2 id="move-heading">Move to Coding</h2>
      {protectedChat ? (
        <p id="move-detail">This chat has an unsent draft or a stopped reply. Finish or clear the draft before moving.
          Stopped replies stay in memory until you restart Redstein.</p>
      ) : (
        <>
          <p id="move-detail">Move “{chat.title}” and its saved messages to Coding? Project instructions,
            files, Canvas documents and permissions stay in Ask Redstein.</p>
          {projects ? (
            <label>Coding project
              <select value={destination} disabled={busy} onChange={event => {
                setDestination(event.target.value)
                setError('')
              }}>
                <option value="">Choose a project</option>
                {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
                <option value="new">+ New project…</option>
              </select>
            </label>
          ) : !error && <p role="status">Loading Coding projects…</p>}
          {creating && <>
            <input aria-label="Project name" placeholder="Project name" value={name} disabled={busy}
              aria-invalid={length > 80} autoFocus onChange={event => {
                setName(event.target.value)
                setError('')
              }} />
            <p className="name-length">{length} / 80</p>
          </>}
          {error && <p role="alert">{error}</p>}
        </>
      )}
      <footer>
        <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
        {!protectedChat && <button type="button" className="confirm-rename" disabled={!valid || busy}
          onClick={confirm}>{creating ? 'Create project' : 'Move chat'}</button>}
      </footer>
    </Dialog>
  )
}
