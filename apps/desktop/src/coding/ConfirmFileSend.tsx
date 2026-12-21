import { useEffect, useId, useState } from 'react'
import type { ReviewedFile } from '../bridge/projects'
import { Dialog } from '../shared/ui/Dialog'
import type { DraftFile } from './useCodingDraftFiles'

type Props = {
  projectId: string
  files: DraftFile[]
  destination: string
  question: string
  local: boolean
  cancel: () => void
  confirm: (files: ReviewedFile[]) => void
}

export function ConfirmFileSend({ projectId, files, destination, question, local, cancel, confirm }: Props) {
  const title = useId()
  const [review, setReview] = useState<ReviewedFile[] | { error: string }>()

  useEffect(() => {
    let active = true
    async function load() {
      const reviewed: ReviewedFile[] = []
      let length = 0
      for (const file of files) {
        const result = await window.codingRepository.preview(projectId, file.source, file.path)
          .catch(() => ({ error: 'Could not read this file.' }))
        if (!active) return
        if ('error' in result) return setReview({ error: file.path + ' — ' + result.error })
        length += result.text.length
        if (length > 48000) return setReview({ error: 'Choose smaller files or remove attachments. The limit is 48,000 formatted characters.' })
        reviewed.push({ ...file, reviewedText: result.text })
      }
      setReview(reviewed)
    }
    void load()
    return () => { active = false }
  }, [files, projectId])

  return (
    <Dialog className="coding-review coding-send-review" aria-labelledby={title} onCancel={cancel}>
      <h2 id={title}>Review before sending</h2>
      <p>Send to <strong>{destination}</strong></p>
      <p>{local ? 'Ollama will process these files on this device.' :
        'OpenAI will receive the relative paths and full text below. Check for secrets or private data.'}
        {' '}Files are included for this reply only. The saved reply may quote them.</p>
      <div className="coding-send-content">
        <strong>Your message</strong>
        <p>{question}</p>
        {!review ? <p role="status">Reading attached files locally…</p> :
          'error' in review ? <p role="alert">{review.error}</p> :
          review.map(file => (
            <section key={file.source + '/' + file.path}>
              <p><bdi>{file.source}</bdi> · Local folder</p>
              <strong><bdi>{file.path}</bdi></strong>
              {file.reviewedText ? <pre tabIndex={0}>{file.reviewedText}</pre> : <p>Empty file</p>}
            </section>
          ))}
      </div>
      <footer>
        <button type="button" onClick={cancel}>Cancel</button>
        <button type="button" disabled={!Array.isArray(review)}
          onClick={() => { if (Array.isArray(review)) confirm(review) }}>Send with files</button>
      </footer>
    </Dialog>
  )
}
