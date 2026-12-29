import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Attachment, AttachmentInfo, DraftAttachment, LocalImageDraft, SheetDraft } from '../../bridge/attachments'
import { bytes, previewText } from './attachmentFiles'
import { columnLabel, point } from './spreadsheets/sheetRange'
import './Attachments.css'

export function sizeLabel(size: number) {
  if (size < 1024) return `${size} B`
  if (size < 1024 * 1024) return `${Math.ceil(size / 1024)} KB`
  return `${(size / (1024 * 1024)).toFixed(1)} MB`
}

function ImagePreview({ file }: { file: Attachment | LocalImageDraft }) {
  const [preview, setPreview] = useState<{ file: Attachment | LocalImageDraft; url: string }>()
  useEffect(() => {
    if (!URL.createObjectURL) return
    const image = 'image' in file ? file.image : new Blob([bytes(file)], { type: file.mime })
    const url = URL.createObjectURL(image)
    setPreview({ file, url })
    return () => URL.revokeObjectURL(url)
  }, [file])
  if (preview?.file !== file) return null
  return <img className={'image' in file ? 'local-draft-image' : undefined} src={preview.url} alt={file.name} />
}

export function FileLabel({ file }: { file: AttachmentInfo | SheetDraft }) {
  return (
    <>
      <svg aria-hidden="true" width="18" height="20" viewBox="0 0 18 20" stroke="currentColor" fill="none" strokeWidth="1.4">
        <path d="M3 1h7l5 5v13H3zM10 1v5h5M6 10h6M6 14h5" />
      </svg>
      <span className="file-label">
        <b dir="auto">{file.name}</b>
        {'selection' in file ? <small>{file.selection.range} · {file.preview.total === undefined
          ? 'Values only' : 'Total ' + file.preview.total}</small>
          : <small>{file.name.split('.').pop()?.toUpperCase()} · {sizeLabel(file.size)}</small>}
      </span>
    </>
  )
}

type MessageLocation = { chatId: string; turnId: string }

function SentImage({ chatId, turnId, position, file }: MessageLocation & { position: number; file: AttachmentInfo }) {
  const placeholder = useRef<HTMLDivElement>(null)
  const [url, setUrl] = useState('')
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    let src = ''
    async function load() {
      try {
        const result = await window.desktopChats.image(chatId, turnId, position)
        if (cancelled) return
        if ('error' in result || result.mime !== file.mime) {
          setFailed(true)
          return
        }
        src = URL.createObjectURL(new Blob([bytes({ ...file, data: result.data })], { type: file.mime }))
        setUrl(src)
      } catch {
        if (!cancelled) setFailed(true)
      }
    }

    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        observer?.disconnect()
        void load()
      }
    }, { rootMargin: '400px' })
    if (observer && placeholder.current) observer.observe(placeholder.current)
    else void load()
    return () => {
      cancelled = true
      observer?.disconnect()
      if (src) URL.revokeObjectURL(src)
    }
  }, [chatId, turnId, position, file])

  if (failed) return <div className="file-chip" title="Image unavailable"><FileLabel file={file} /></div>
  if (!url) return <div ref={placeholder} className="sent-image-loading" aria-busy="true" />
  return (
    <>
      <button className="sent-image" type="button" aria-label={`Preview ${file.name}`} onClick={() => setOpen(true)}>
        <img src={url} alt={file.name} onError={() => setFailed(true)} />
      </button>
      {open && <PreviewDialog file={file} close={() => setOpen(false)}>
        <img src={url} alt={file.name} />
      </PreviewDialog>}
    </>
  )
}

export function AttachmentList({ chatId, turnId, files }: MessageLocation & { files: AttachmentInfo[] }) {
  if (!files.length) return null
  return (
    <div className="attachment-strip sent-files">
      {files.map((file, index) => file.mime.startsWith('image/')
        ? <SentImage key={index} chatId={chatId} turnId={turnId} position={index} file={file} />
        : <div className="file-chip" key={index} title={file.name}><FileLabel file={file} /></div>
      )}
    </div>
  )
}

function PreviewDialog({ file, children, close }: { file: AttachmentInfo; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const current = dialog.current!
    current.showModal()
    return () => current.close()
  }, [])
  return (
    <dialog className="attachment-preview" ref={dialog} aria-label="Attachment preview" onCancel={close}>
      <header>
        <FileLabel file={file} />
        <button type="button" aria-label="Close preview" onClick={close}>×</button>
      </header>
      {children}
    </dialog>
  )
}

function SelectedCells({ file }: { file: SheetDraft }) {
  const { sheet, range, rows } = file.selection
  const start = point(range.split(':')[0])!
  return <>
    <p><bdi>{sheet}</bdi>!{range} · {file.preview.total === undefined
      ? 'No total for text or blank cells' : 'Local total ' + file.preview.total}</p>
    <div className="selected-cells" tabIndex={0}>
      <table aria-label="Selected spreadsheet cells">
        <thead><tr><th />{rows[0].map((_, i) => <th key={i} scope="col">{columnLabel(start.column + i)}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => (
          <tr key={index}>
            <th scope="row">{start.row + index}</th>
            {row.map((cell, i) => <td key={i}>{typeof cell === 'string' ? cell : cell?.number}</td>)}
          </tr>
        ))}</tbody>
      </table>
    </div>
  </>
}

export function AttachmentPreview({ file, close }: { file: DraftAttachment; close: () => void }) {
  if ('selection' in file) return <PreviewDialog file={file} close={close}><SelectedCells file={file} /></PreviewDialog>
  if ('image' in file) return (
    <PreviewDialog file={file} close={close}>
      <ImagePreview file={file} />
      <p className="local-image-details">
        {file.width} × {file.height} px · {file.image.type !== file.mime && 'Converted to '}
        {file.image.type.slice(6).toUpperCase()} · {sizeLabel(file.image.size)}
      </p>
    </PreviewDialog>
  )
  const text = previewText(file)
  return (
    <PreviewDialog file={file} close={close}>
      {'extractedText' in file && <p>{file.mime === 'application/pdf'
        ? 'Selectable text only. Check the reading order. Images and layout are omitted.'
        : 'Body text only. Check the table order. Images, headers, footers and notes are omitted.'}</p>}
      {'data' in file && file.mime.startsWith('image/') ? <ImagePreview file={file} /> :
        text !== null ? <pre>{text}</pre> : <p>Content preview is unavailable for this file type.</p>}
    </PreviewDialog>
  )
}

export function DraftFiles({ files, disabled, onRemove }: {
  files: DraftAttachment[]
  disabled: boolean
  onRemove: (index: number) => void
}) {
  const [preview, setPreview] = useState<DraftAttachment | null>(null)
  return (
    <div className="attachment-strip draft-files">
      {files.map((file, index) => (
        <div className="file-chip" key={index}>
          <button type="button" aria-label={`Preview ${file.name}`} title={file.name} onClick={() => setPreview(file)}>
            {('image' in file || ('data' in file && file.mime.startsWith('image/'))) && <ImagePreview file={file} />}
            <FileLabel file={file} />
          </button>
          <button type="button" disabled={disabled} aria-label={`Remove ${file.name}`} onClick={() => onRemove(index)}>×</button>
        </div>
      ))}
      {preview && files.includes(preview) && <AttachmentPreview file={preview} close={() => setPreview(null)} />}
    </div>
  )
}
