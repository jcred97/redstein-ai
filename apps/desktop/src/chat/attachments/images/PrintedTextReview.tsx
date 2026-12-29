import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { LocalImageDraft } from '../../../bridge/attachments'
import './PrintedTextReview.css'

export type ImageModeChange = (file: LocalImageDraft, printedText: string | null | undefined) => string | undefined

type ReviewProps = {
  file: LocalImageDraft
  children: ReactNode
  onImageMode: ImageModeChange
  close: () => void
}

export function PrintedTextReview({ file, children, onImageMode, close }: ReviewProps) {
  const selected = file.printedText !== undefined
  const [text, setText] = useState(file.printedText ?? undefined)
  const [reading, setReading] = useState(false)
  const [enlarged, setEnlarged] = useState(false)
  const [error, setError] = useState('')
  const scan = useRef<AbortController | null>(null)
  useEffect(() => () => scan.current?.abort(), [])

  function changeMode(value: string | null | undefined) {
    const message = onImageMode(file, value)
    setError(message ?? '')
    return !message
  }

  function cancel() {
    scan.current?.abort()
    scan.current = null
    setReading(false)
  }

  async function read() {
    if (scan.current || (!selected && !changeMode(null))) return
    const request = new AbortController()
    scan.current = request
    setError('')
    setReading(true)
    try {
      const { readPrintedText } = await import('./readPrintedText')
      request.signal.throwIfAborted()
      const result = await readPrintedText(file, request.signal)
      if (!request.signal.aborted) setText(result)
    } catch (failure) {
      if (!request.signal.aborted) setError(failure instanceof Error ? failure.message : 'Could not read this image.')
    } finally {
      if (scan.current === request && !request.signal.aborted) {
        scan.current = null
        setReading(false)
      }
    }
  }

  return (
    <section className="printed-text-review" data-selected={selected || undefined}>
      <div className="image-modes" role="group" aria-label="How to use this image">
        <button type="button" aria-pressed={!selected} onClick={() => {
          if (!selected) return
          cancel()
          setEnlarged(false)
          if (changeMode(undefined)) setText(undefined)
        }}>Understand image</button>
        <button type="button" aria-pressed={selected} onClick={() => {
          if (!selected) void read()
        }}>Read printed text</button>
      </div>
      <div className="image-review-content">
        <div className="print-source">
          <div className={enlarged ? 'enlarged-print' : undefined} tabIndex={enlarged ? 0 : undefined}>{children}</div>
          {selected && <button type="button" onClick={() => setEnlarged(!enlarged)}>
            {enlarged ? 'Fit image' : 'Enlarge image'}
          </button>}
        </div>
        {selected && <div className="print-editor">
          {reading ? <>
            <p role="status">Reading English text on this PC…</p>
            <button type="button" onClick={cancel}>Cancel scanning</button>
          </> : text !== undefined ? <>
            <label>Printed text
              <textarea spellCheck={false} value={text} onChange={event => {
                setText(event.target.value)
                setError('')
              }} />
            </label>
            <p role="status">{text.trim().length === 1
              ? 'Check this character carefully. The reader can mistake a shape for a letter or digit.'
              : 'Check the text and correct any mistakes.'} Only the file name and approved text go to the local model.</p>
            {error && <p role="alert">{error}</p>}
            <button type="button" className="use-printed-text" disabled={!text.trim()}
              onClick={() => { if (changeMode(text)) close() }}>Use text</button>
          </> : <>
            {error ? <p role="alert">{error}</p> : <p>Read the English text on this PC, then review it before sending.</p>}
            <button type="button" onClick={read}>Try again</button>
          </>}
        </div>}
      </div>
      {!selected && error && <p role="alert">{error}</p>}
    </section>
  )
}
