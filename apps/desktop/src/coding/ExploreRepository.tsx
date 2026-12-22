import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ExplorationProgress, ExplorationResult } from '../bridge/projects'
import { Dialog } from '../shared/ui/Dialog'
import type { DraftFile } from './useCodingDraftFiles'

type Progress = Omit<ExplorationProgress, 'requestId'>
export type Exploration = ExplorationResult & { paths: string[] }
type Props = {
  projectId: string
  question: string
  files: DraftFile[]
  cancel: () => void
  skip: () => void
  complete: (result: Exploration) => void
}

export function ExplorationActivity({ result }: { result: ExplorationResult | Progress }) {
  return (
    <p role="status" className="coding-exploration-activity">
      {'files' in result ? 'Explored locally' : 'Exploring locally…'} · {result.folders} {result.folders === 1 ? 'folder' : 'folders'} · {' '}
      {'files' in result ? result.files.length : result.selected} found · {result.skipped} skipped
      {'limited' in result && result.limited && ' · Limit reached. Coverage is partial.'}
    </p>
  )
}

export function ExploreRepository({ projectId, question, files, cancel, skip, complete }: Props) {
  const title = useId()
  const [paths, setPaths] = useState<string[]>()
  const [selected, setSelected] = useState<string[]>([])
  const [error, setError] = useState('')
  const [activity, setActivity] = useState<Progress | ExplorationResult>()
  const running = activity && !('files' in activity)
  const pending = useRef<string | null>(null)
  const repository = window.codingRepository

  useEffect(() => {
    let active = true
    repository.sources(projectId).then(result => {
      if (!active) return
      if ('error' in result) return setError(result.error)
      setPaths(result.paths)
      setSelected(result.paths.slice(0, 1))
    }).catch(() => { if (active) setError('Could not load source folders.') })
    return () => { active = false }
  }, [projectId, repository])

  useLayoutEffect(() => {
    const unsubscribe = repository.onExploreProgress(event => {
      if (event.requestId === pending.current) setActivity(event)
    })
    return () => {
      unsubscribe()
      const id = pending.current
      pending.current = null
      if (id) void repository.cancelExplore(projectId, id).catch(() => {})
    }
  }, [projectId, repository])

  async function explore() {
    if (pending.current || !selected.length || !paths) return
    const id = crypto.randomUUID()
    pending.current = id
    setActivity({ folders: 0, skipped: 0, selected: 0 })
    setError('')
    const result = await repository.explore(projectId, id, selected, question, files)
      .catch(() => ({ error: 'Could not explore these folders.' }))
    if (pending.current !== id) return
    pending.current = null
    if ('error' in result) {
      setActivity(undefined)
      setError(result.error)
    } else if (!result.files.length) {
      setActivity(result)
      setError('No additional files found. Try another folder or attach files manually.')
    } else complete({ ...result, paths })
  }

  return (
    <Dialog className="coding-review coding-send-review" aria-labelledby={title} onCancel={cancel}>
      <h2 id={title}>Explore repository?</h2>
      <p>Allow Redstein to search the checked folders and read relevant text locally for this question only.
        You can review files before sharing. No edits or commands.</p>
      <p>Up to 10 files and 48,000 formatted characters, including manual attachments.</p>
      <div className="coding-send-content">
        <p>{question}</p>
        {!paths && !error && <p role="status">Loading source folders…</p>}
        {paths?.length === 0 && <p>Add a source folder in Local project settings to explore this project.</p>}
        {paths?.map(path => (
          <label className="coding-source-choice" key={path}>
            <input type="checkbox" checked={selected.includes(path)} disabled={running}
              onChange={event => setSelected(event.target.checked ? [...selected, path] : selected.filter(p => p !== path))} />
            <bdi>{path}</bdi>
          </label>
        ))}
      </div>
      {activity && <ExplorationActivity result={activity} />}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" onClick={cancel}>Cancel</button>
        {!running && <>
          <button type="button" onClick={skip}>{files.length ? 'Review attachments only' : 'Send without exploration'}</button>
          <button type="button" disabled={!selected.length} onClick={explore}>Explore locally</button>
        </>}
      </footer>
    </Dialog>
  )
}
