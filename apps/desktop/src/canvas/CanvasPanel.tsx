import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Dialog } from '../shared/ui/Dialog'
import { ExportDialog } from '../documents/ExportDialog'
import { downloadDocument, type DocumentSource } from '../documents/downloadDocument'
import { MarkdownContent } from '../documents/MarkdownContent'
import type { CanvasDocument, DocumentSummary } from '../bridge/canvas'
import type { CanvasSeed } from './canvasTypes'
import './CanvasPanel.css'

type CanvasProps = {
  visible: boolean
  seed?: CanvasSeed
  canInsert: boolean
  onInsert: (text: string) => void
  onClose: () => void
  onHide: () => void
  onDirtyChange: (dirty: boolean) => void
}

type Confirmation = { label: string; message: string; accept: () => void }

function ConfirmAction({ action, cancel }: { action: Confirmation; cancel: () => void }) {
  return (
    <Dialog className="delete-dialog" aria-labelledby="canvas-confirm"
      aria-describedby="canvas-warning" onCancel={cancel}>
      <h2 id="canvas-confirm">{action.label}?</h2>
      <p id="canvas-warning">{action.message}</p>
      <footer>
        <button type="button" onClick={cancel}>Cancel</button>
        <button type="button" className="confirm-delete" onClick={() => {
          cancel()
          action.accept()
        }}>{action.label}</button>
      </footer>
    </Dialog>
  )
}

export function CanvasPanel({ visible, seed, canInsert, onInsert, onClose, onHide, onDirtyChange }: CanvasProps) {
  const libraryRevision = useRef(0)
  const [documents, setDocuments] = useState<DocumentSummary[]>([])
  const [saved, setSaved] = useState<CanvasDocument | null>(null)
  const [title, setTitle] = useState(seed?.title ?? '')
  const [content, setContent] = useState(seed?.content ?? '')
  const [preview, setPreview] = useState(false)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [exportTarget, setExportTarget] = useState<DocumentSource | null>(null)
  useLayoutEffect(() => {
    if (!visible) setExportTarget(null)
  }, [visible])
  const dirty = title !== (saved?.title ?? '') || content !== (saved?.content ?? '')
  const name = title.trim()
  const validTitle = !!name && Array.from(name).length <= 100
  const tooLong = content.length > 200000 && Array.from(content).length > 200000
  const canSave = !busy && dirty && validTitle && !tooLong
  const status = busy || (dirty ? 'Unsaved changes' : saved ? 'Saved locally' : 'New document')

  useLayoutEffect(() => {
    onDirtyChange(dirty || !!busy || !!confirmation)
  }, [onDirtyChange, dirty, busy, confirmation])

  function display(doc: CanvasDocument | null, draft?: CanvasSeed) {
    setSaved(doc)
    setTitle(doc?.title ?? draft?.title ?? '')
    setContent(doc?.content ?? draft?.content ?? '')
    setPreview(false)
    setError('')
  }

  useLayoutEffect(() => {
    display(null, seed)
    setConfirmation(null)
    setExportTarget(null)
  }, [seed?.key])

  useEffect(() => {
    if (!visible) return
    const revision = ++libraryRevision.current
    async function loadLibrary() {
      try {
        const result = await window.desktopChats.canvasDocuments()
        if (revision !== libraryRevision.current) return
        if ('error' in result) throw new Error(result.error)
        setDocuments(result.documents)
      } catch (failure) {
        if (revision === libraryRevision.current) setError(failure instanceof Error ? failure.message : 'Could not load documents.')
      }
    }
    void loadLibrary()
    return () => { libraryRevision.current++ }
  }, [visible])

  function guard(accept: () => void) {
    if (dirty) setConfirmation({ label: 'Discard changes', message: 'Your unsaved edits will be lost.', accept })
    else accept()
  }

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label)
    setError('')
    try {
      await action()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not update this document.')
    } finally {
      setBusy('')
    }
  }

  function open(id: string) {
    guard(() => void run('Loading…', async () => {
      const result = await window.desktopChats.canvasDocument(id)
      if ('error' in result) throw new Error(result.error)
      display(result)
    }))
  }

  function save() {
    if (!canSave) return
    void run('Saving…', async () => {
      const result = saved
        ? await window.desktopChats.saveCanvasDocument(saved.id, name, content, saved.version)
        : await window.desktopChats.createCanvasDocument(name, content)
      if ('error' in result) throw new Error(result.error)
      const { id, title, updatedAt, version } = result
      libraryRevision.current++
      setDocuments(previous => [{ id, title, updatedAt, version }, ...previous.filter(doc => doc.id !== id)])
      setSaved(result)
      setTitle(title)
      setContent(result.content)
    })
  }

  function remove() {
    if (!saved) return
    setConfirmation({
      label: 'Delete document',
      message: `“${saved.title}” and any unsaved edits will be permanently removed from the local library.`,
      accept: () => void run('Deleting…', async () => {
        const result = await window.desktopChats.deleteCanvasDocument(saved.id, saved.version)
        if ('error' in result) throw new Error(result.error)
        if (!result.deleted) throw new Error('Could not delete the document.')
        libraryRevision.current++
        setDocuments(previous => previous.filter(doc => doc.id !== saved.id))
        display(null)
      }),
    })
  }

  return (
    <aside className="canvas-panel" aria-label="Canvas" onKeyDown={event => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        if (!confirmation && !exportTarget && !event.repeat) save()
      }
    }}>
      <header className="canvas-header">
        <strong>Canvas</strong>
        <span>Local documents</span>
        <button className="canvas-hide" type="button" aria-label="Hide canvas" title="Hide canvas" onClick={onHide}>
          <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true">
            <path d="M3 10h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          </svg>
        </button>
        <button className="canvas-back" type="button" onClick={onHide}>Back to chat</button>
        <button type="button" disabled={!!busy} aria-label="Close canvas" title="Close canvas"
          onClick={() => guard(onClose)}>×</button>
      </header>
      <div className="canvas-library">
        <select aria-label="Documents" disabled={!!busy || !documents.length} value={saved?.id ?? ''}
          onChange={event => open(event.target.value)}>
          <option disabled value="">{documents.length ? 'Open document' : 'No saved documents'}</option>
          {documents.map(doc => <option key={doc.id} value={doc.id}>{doc.title}</option>)}
        </select>
        <button type="button" disabled={!!busy} onClick={() => guard(() => display(null))}>
          <span aria-hidden="true">＋ </span>New document
        </button>
        {saved && <button type="button" aria-label="Delete document" title="Delete document"
          disabled={!!busy} onClick={remove}>
          <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor"
            strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <path d="M2 5h16M7 5V2h6v3M4 5l1 13h10l1-13M8 9v5m4-5v5" />
          </svg>
        </button>}
      </div>
      <input className="canvas-title" aria-label="Document title" placeholder="Untitled document"
        value={title} readOnly={!!busy} aria-invalid={dirty && !validTitle}
        onChange={event => setTitle(event.target.value)} />
      <div className="canvas-modes">
        <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>Edit</button>
        <button type="button" aria-pressed={preview} disabled={tooLong} onClick={() => setPreview(true)}>Preview</button>
        <span role="status">{status}</span>
      </div>
      {preview ? (
        <div className="canvas-preview" tabIndex={0}>
          {content.trim() ? <MarkdownContent text={content} label="Canvas’s reply" onOpenSource={window.openChatSource} />
            : 'Write something in Edit to see a preview.'}
        </div>
      ) : (
        <textarea aria-label="Document content" placeholder="Start writing in Markdown…" value={content}
          readOnly={!!busy} aria-invalid={tooLong} onChange={event => setContent(event.target.value)} />
      )}
      {error && <p role="alert">{error}</p>}
      {dirty && !validTitle && <p>Enter a title of 1 to 100 characters to save or export.</p>}
      {tooLong && <p role="alert">Shorten the document to 200,000 characters or fewer.</p>}
      <footer className="canvas-footer">
        <button type="button" disabled={!!busy || !canInsert || !content.trim() || tooLong}
          title="Copy the document into your draft for review" onClick={() => onInsert(content)}>
          Insert into message
        </button>
        <button type="button" disabled={!!busy || !validTitle || !content.trim() || tooLong}
          onClick={() => setExportTarget({ title: name, sections: [{ body: content }] })}>
          Export document
        </button>
        <button type="button" className="canvas-save" title="Save locally (Ctrl+S)" disabled={!canSave}
          onClick={save}>Save document</button>
      </footer>
      {visible && exportTarget && <ExportDialog target={exportTarget} heading="Export document"
        summary="Download a copy with your current edits. Your saved document stays unchanged."
        onExport={downloadDocument} onClose={() => setExportTarget(null)} />}
      {visible && confirmation && <ConfirmAction action={confirmation} cancel={() => setConfirmation(null)} />}
    </aside>
  )
}
