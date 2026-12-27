import { useEffect, useId, useState } from 'react'
import type { ReviewedFile } from '../bridge/projects'
import { FileCodeBlock } from '../documents/MarkdownCode'
import { Dialog } from '../shared/ui/Dialog'
import type { DraftFile } from './useCodingDraftFiles'
import { ExplorationActivity, type Exploration } from './ExploreRepository'

type Props = {
  projectId: string
  files: DraftFile[]
  exploration?: Exploration
  destination: string
  question: string
  local?: 'llama.cpp'
  cancel: () => void
  confirm: (files: ReviewedFile[]) => void
}

export function ConfirmFileSend({ projectId, files, exploration, destination, question, local, cancel, confirm }: Props) {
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
      setReview(reviewed.concat(exploration?.files ?? []))
    }
    void load()
    return () => { active = false }
  }, [files, projectId, exploration])

  const overLimit = exploration && Array.isArray(review) && JSON.stringify(review.map(file => ({
    source: exploration.paths.indexOf(file.source) + 1, path: file.path, text: file.reviewedText,
  }))).length > exploration.jsonLimit

  return (
    <Dialog className="coding-review coding-send-review" aria-labelledby={title} onCancel={cancel}>
      <h2 id={title}>Review before sending</h2>
      {exploration && <ExplorationActivity result={exploration} />}
      <p>Send to <strong>{destination}</strong></p>
      <p>{local ? local + ' will process these files on this device.' :
        'OpenAI will receive the relative paths and full text below. Check for secrets or private data.'}
        {' '}Files are included for this reply only. The saved reply may quote them.</p>
      <div className="coding-send-content">
        <strong>Your message</strong>
        <p>{question}</p>
        {!review ? <p role="status">Reading attached files locally…</p> :
          'error' in review ? <p role="alert">{review.error}</p> :
          !review.length ? <p role="status">All files removed. Cancel to return to your draft.</p> : review.map(file => (
            <section key={file.source + '/' + file.path}>
              {exploration && <button type="button" className="coding-review-remove" aria-label={'Remove ' + file.path}
                onClick={() => setReview(review.filter(item => item !== file))}>Remove</button>}
              <p><bdi>{file.source}</bdi> · Local folder</p>
              <strong><bdi>{file.path}</bdi></strong>
              {file.reviewedText ? <FileCodeBlock path={file.path} text={file.reviewedText} /> : <p>Empty file</p>}
            </section>
          ))}
      </div>
      {overLimit && <p role="alert">Remove files to stay within 48,000 formatted characters.</p>}
      <footer>
        <button type="button" onClick={cancel}>Cancel</button>
        <button type="button" disabled={!Array.isArray(review) || !review.length || overLimit}
          onClick={() => { if (Array.isArray(review) && review.length && !overLimit) confirm(review) }}>Send with files</button>
      </footer>
    </Dialog>
  )
}
