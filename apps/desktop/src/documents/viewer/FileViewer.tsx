import { useEffect, useRef, useState } from 'react'
import { Dialog } from '../../shared/ui/Dialog'
import { checkFile, fileFilter, type OpenFile } from './fileTypes'
import { MediaPreview } from './MediaPreview'
import { OfficePreview } from './OfficePreview'
import { TextEditor } from './TextEditor'
import './FileViewer.css'

function FileContent({ file, format, onDirtyChange }: OpenFile & { onDirtyChange: (dirty: boolean) => void }) {
  if (format === 'docx' || format === 'xlsx') return <OfficePreview file={file} format={format} />
  if (format === 'pdf' || format === 'image') return <MediaPreview file={file} format={format} />
  return <TextEditor file={file} format={format} onDirtyChange={onDirtyChange} />
}

export function FileViewer({ active }: { active: boolean }) {
  const picker = useRef<HTMLInputElement>(null)
  const [current, setCurrent] = useState<OpenFile | null>(null)
  const [revision, setRevision] = useState(0)
  const [dirty, setDirty] = useState(false)
  const [pending, setPending] = useState<OpenFile | null | undefined>()
  const [error, setError] = useState('')

  useEffect(() => {
    if (!dirty) return
    function guard(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [dirty])

  function replace(next: OpenFile | null) {
    setPending(undefined)
    setDirty(false)
    setError('')
    setCurrent(next)
    setRevision(value => value + 1)
  }

  function choose(file: File | null) {
    const next = file && checkFile(file)
    if (next && 'error' in next) {
      setError(next.error)
      return
    }
    if (dirty) setPending(next)
    else replace(next)
  }

  const readOnly = current && ['pdf', 'image', 'docx', 'xlsx'].includes(current.format)
  return (
    <main className="file-viewer" hidden={!active} aria-labelledby="desk-title"
      onDragOver={event => {
        if (event.dataTransfer.types.includes('Files')) event.preventDefault()
      }}
      onDrop={event => {
        const files = event.dataTransfer.files
        if (!files.length) return
        event.preventDefault()
        if (files.length === 1) choose(files[0])
        else setError('Drop one file at a time.')
      }}>
      <header className="file-viewer-header">
        <h1 id="desk-title">My desk</h1>
        <input hidden type="file" ref={picker} aria-label="Choose local file" accept={fileFilter}
          onChange={event => {
            const file = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (file) choose(file)
          }} />
        <button type="button" onClick={() => picker.current?.click()}>Open file</button>
      </header>
      {error && <p role="alert">{error}</p>}
      {current ? (
        <>
          <div className="file-viewer-info">
            <strong title={current.file.name}><bdi>{current.file.name}</bdi></strong>
            <span role="status">{readOnly ? 'Read-only' : dirty ? 'Edited copy' : 'Editable copy'}</span>
            <button type="button" onClick={() => choose(null)}>Close file</button>
          </div>
          <div className="file-viewer-body">
            <FileContent key={revision} {...current} onDirtyChange={setDirty} />
          </div>
        </>
      ) : (
        <section className="file-viewer-empty">
          <svg width="42" height="42" viewBox="0 0 32 32" fill="none" stroke="currentColor"
            strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 25V7a2 2 0 0 1 2-2h8l3 4h11a2 2 0 0 1 2 2v3M3 26l4-12h23l-4 12H3Z" />
          </svg>
          <h2>Drop a file here or choose Open file</h2>
          <p>Files stay on this device. Your original stays unchanged.</p>
          <dl>
            <dt>Edit a copy</dt><dd>UTF-8 text, Markdown, CSV, TSV and code · 2 MiB</dd>
            <dt>Read-only</dt><dd>Word (.docx) and Excel (.xlsx) · 10 MiB</dd>
            <dt>Read-only</dt><dd>PDF, PNG, JPEG, GIF and WebP · 25 MiB</dd>
          </dl>
        </section>
      )}
      {pending !== undefined && active && (
        <Dialog className="delete-dialog" aria-labelledby="discard-file" onCancel={() => setPending(undefined)}>
          <h2 id="discard-file">Discard edits?</h2>
          <p>Edits to {current?.file.name} will be lost unless you saved a copy.</p>
          <footer>
            <button type="button" onClick={() => setPending(undefined)}>Keep editing</button>
            <button type="button" className="confirm-delete" onClick={() => replace(pending)}>Discard edits</button>
          </footer>
        </Dialog>
      )}
    </main>
  )
}
