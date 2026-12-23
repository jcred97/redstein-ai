import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import type { ExplorationProgress, ExplorationResult, RepositoryDestination } from '../bridge/projects'
import { useRepositoryAccess } from './useRepositoryAccess'
import { isLlama } from '../chat/models/localConnections'
import { Dialog } from '../shared/ui/Dialog'
import type { DraftFile } from './useCodingDraftFiles'

type Progress = Omit<ExplorationProgress, 'requestId'>
export type Exploration = ExplorationResult & { paths: string[] }
type Props = RepositoryDestination & {
  chatId: string
  destination: string
  send: (accessId: string) => void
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

export function ExploreRepository({ projectId, chatId, question, files, cancel, skip, complete, destination, connection, accountKey, send }: Props) {
  const title = useId()
  const [paths, setPaths] = useState<string[]>()
  const [selected, setSelected] = useState<string[]>([])
  const [error, setError] = useState('')
  const [activity, setActivity] = useState<Progress | ExplorationResult>()
  const running = activity && !('files' in activity)
  const pending = useRef<string | null>(null)
  const repository = window.codingRepository
  const access = useRepositoryAccess(projectId, chatId, connection, accountKey, files.length > 0 || isLlama(connection))
  const { scope, mode, grant } = access
  const sources = mode === 'trusted' ? scope?.trusted ?? [] : selected
  const permitted = sources.length > 0 && (mode === 'review' || !!grant)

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
    if (pending.current || !permitted || !paths) return
    const id = crypto.randomUUID()
    pending.current = id
    setActivity({ folders: 0, skipped: 0, selected: 0 })
    setError('')
    const result = await (grant
      ? repository.explore(projectId, id, sources, question, files, grant)
      : repository.explore(projectId, id, sources, question, files))
      .catch(() => ({ error: 'Could not explore these folders.' }))
    if (pending.current !== id) return
    pending.current = null
    access.setConsent(false)
    if ('error' in result) {
      setActivity(undefined)
      setError(result.error)
    } else if (grant || 'accessId' in result) {
      setActivity(undefined)
      if (grant && 'accessId' in result && typeof result.accessId === 'string' && result.accessId.trim() && !('files' in result)) {
        send(result.accessId)
      } else setError('Could not verify file permissions. Try again.')
    } else if (!result.files.length) {
      setActivity(result)
      setError('No additional files found. Try another folder or attach files manually.')
    } else complete({ ...result, paths })
  }

  return (
    <Dialog className="coding-review coding-send-review" aria-labelledby={title} onCancel={cancel}>
      <h2 id={title}>Explore repository?</h2>
      <p>Redstein can search the checked folders and read relevant text. No edits or commands.</p>
      {mode === 'review' && <p>Up to 10 files and 48,000 formatted characters, including manual attachments.</p>}
      <div className="coding-send-content">
        <p>{question}</p>
        {!paths && !error && <p role="status">Loading source folders…</p>}
        {paths?.length === 0 && <p>Add a source folder in Local project settings to explore this project.</p>}
        {paths?.map(path => (
          <label className="coding-source-choice" key={path}>
            <input type="checkbox" checked={sources.includes(path)} disabled={running || mode === 'trusted'}
              onChange={event => {
                access.setConsent(false)
                setSelected(event.target.checked ? [...selected, path] : selected.filter(p => p !== path))
              }} />
            <bdi>{path}</bdi>
          </label>
        ))}
      </div>
      {scope && !!paths?.length && (
        <fieldset className="coding-permission" disabled={running}>
          <legend>Repository access</legend>
          {(['review', 'once', 'trust', 'trusted'] as const).map(option =>
            option === 'trusted' && !scope.trusted.length ? null : (
              <label key={option}>
                <input type="radio" name="repository-access" checked={mode === option}
                  onChange={() => {
                    setActivity(undefined)
                    setError('')
                    access.choose(option)
                  }} />
                {{ review: 'Review files', once: 'Allow once', trust: 'Trust this project', trusted: 'Use saved trust' }[option]}
              </label>
            ))}
        </fieldset>
      )}
      {access.error && <p role="alert">{access.error}</p>}
      {mode === 'review' ? <p>Review the files and destination before sharing for this question only.</p> : (
        <>
          <p>Let <strong>{destination}</strong> · {scope?.label} search and read the checked folders without file review.</p>
          {mode === 'once' && <p>Access ends after this turn.</p>}
          {mode === 'trust' && <p>Saving trust replaces the previous permission across chats and restarts.
            Stopping a turn keeps saved trust. Revoke it in Local project settings.</p>}
          {mode === 'trusted' && <p>Using saved permission for the checked folders. Revoke it in Local project settings.</p>}
          {access.needsConsent && (
            <label className="coding-source-choice">
              <input type="checkbox" disabled={running} checked={access.consent}
                onChange={event => access.setConsent(event.target.checked)} />
              Allow sharing paths, search matches and file text with OpenAI ({scope?.label}){' '}
              {mode === 'once' ? 'for this turn only' : 'until trust is revoked'}.
            </label>
          )}
        </>
      )}
      {activity && (mode === 'review' ? <ExplorationActivity result={activity} />
        : <p role="status">Checking repository access…</p>)}
      {error && <p role="alert">{error}</p>}
      <footer>
        <button type="button" onClick={cancel}>Cancel</button>
        {!running && <>
          <button type="button" onClick={skip}>{files.length ? 'Review attachments only' : 'Send without exploration'}</button>
          <button type="button" disabled={!permitted} onClick={explore}>
            {mode === 'review' ? 'Explore locally' : mode === 'trust' ? 'Trust and send' : 'Explore and send'}
          </button>
        </>}
      </footer>
    </Dialog>
  )
}
