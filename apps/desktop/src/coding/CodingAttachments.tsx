import { useEffect, useId, useState } from 'react'
import { FileCodeBlock } from '../documents/MarkdownCode'
import { Dialog } from '../shared/ui/Dialog'
import type { DraftFile } from './useCodingDraftFiles'

type AttachmentProps = {
  projectId?: string
  files: DraftFile[]
  busy: boolean
  remove: (file: DraftFile) => void
  clear: () => void
}

export function CodingAttachments({ projectId, files, busy, remove, clear }: AttachmentProps) {
  const [review, setReview] = useState<DraftFile>()
  return (
    <div className="coding-attachments" role="group" aria-label="Attached files">
      <div className="coding-attachment-list">
        {files.map(file => {
          const { source, path } = file
          const label = `${path} from ${source}`
          return (
            <div className="coding-attachment" key={source + '/' + path}>
              <button type="button" disabled={!projectId || busy} aria-label={`Review ${label}`}
                title={source + '\\' + path.replaceAll('/', '\\')} onClick={() => setReview(file)}>
                <small>{source.split('\\').at(-1)}</small>
                <bdi>{path}</bdi>
              </button>
              <button type="button" disabled={busy} aria-label={`Remove ${label}`} title="Remove attachment"
                onClick={() => remove(file)}>×</button>
            </div>
          )
        })}
      </div>
      <button type="button" disabled={busy} onClick={clear}>Clear attachments</button>
      {projectId && review && files.includes(review) && (
        <AttachmentReview projectId={projectId} file={review} close={() => setReview(undefined)}
          remove={() => {
            setReview(undefined)
            remove(review)
          }} />
      )}
    </div>
  )
}

function AttachmentReview({ projectId, file, close, remove }: {
  projectId: string
  file: DraftFile
  close: () => void
  remove: () => void
}) {
  const title = useId()
  const [result, setResult] = useState<{ text: string } | { error: string }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    setResult(undefined)
    window.codingRepository.preview(projectId, file.source, file.path)
      .catch(() => ({ error: 'Could not preview this file.' }))
      .then(value => { if (active) setResult(value) })
    return () => { active = false }
  }, [projectId, file, attempt])

  return (
    <Dialog className="coding-review" aria-labelledby={title} onCancel={close}>
      <h2 id={title}>Review attachment</h2>
      <button type="button" className="dialog-close" aria-label="Close" onClick={close}>×</button>
      <p><bdi>{file.source}</bdi></p>
      <strong><bdi>{file.path}</bdi></strong>
      {!result ? <p role="status">Loading preview…</p> :
        'error' in result ? <div role="alert">{result.error} <button type="button"
          onClick={() => setAttempt(value => value + 1)}>Retry</button></div> :
        result.text ? <FileCodeBlock path={file.path} text={result.text} /> : <p role="status">Empty file</p>}
      <footer>
        <p>Read-only · Local only</p>
        <button type="button" onClick={remove}>Remove attachment</button>
      </footer>
    </Dialog>
  )
}
