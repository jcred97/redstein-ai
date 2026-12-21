import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentLoadingTask, PDFDocumentProxy, PDFWorker, RenderTask } from 'pdfjs-dist'
import './MediaPreview.css'

type MediaProps = { file: File; format: 'pdf' | 'image' }

function PdfPage({ pdf, page }: { pdf: PDFDocumentProxy; page: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')

  useEffect(() => {
    let cancelled = false
    let render: RenderTask | undefined
    async function paint() {
      const source = await pdf.getPage(page)
      if (cancelled || !canvas.current) return
      try {
        const { width, height } = source.getViewport({ scale: 1 })
        const scale = Math.min(3, 8192 / Math.max(width, height), Math.sqrt(8_000_000 / (width * height)))
        const viewport = source.getViewport({ scale })
        canvas.current.width = Math.ceil(viewport.width)
        canvas.current.height = Math.ceil(viewport.height)
        render = source.render({ canvas: canvas.current, viewport })
        await render.promise
        if (!cancelled) setStatus('ready')
      } finally {
        source.cleanup()
      }
    }
    paint().catch(() => { if (!cancelled) setStatus('error') })
    return () => {
      cancelled = true
      render?.cancel()
    }
  }, [pdf, page])

  return <>
    {status === 'loading' && <p role="status">Rendering page…</p>}
    {status === 'error' && <p role="alert">Could not render this page.</p>}
    <canvas ref={canvas} hidden={status !== 'ready'} role="img" aria-label={`PDF page ${page}`} />
  </>
}

export function MediaPreview({ file, format }: MediaProps) {
  const [pdf, setPdf] = useState<PDFDocumentProxy>()
  const [image, setImage] = useState('')
  const [error, setError] = useState('')
  const [page, setPage] = useState(1)
  const [zoom, setZoom] = useState(100)

  useEffect(() => {
    setError('')
    setPdf(undefined)
    setImage('')
    setPage(1)
    setZoom(100)
    if (format === 'image') {
      const url = URL.createObjectURL(file.slice(0, file.size, 'application/octet-stream'))
      setImage(url)
      return () => URL.revokeObjectURL(url)
    }
    let cancelled = false
    let task: PDFDocumentLoadingTask | undefined
    let worker: PDFWorker | undefined
    let port: Worker | undefined
    async function load() {
      const [library, workerUrl, data] = await Promise.all([
        import('pdfjs-dist/legacy/build/pdf.mjs'),
        import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
        file.arrayBuffer(),
      ])
      if (cancelled) return
      port = new Worker(workerUrl.default, { type: 'module' })
      worker = library.PDFWorker.create({ port })
      task = library.getDocument({
        data, worker, useWasm: false, disableFontFace: true, stopAtErrors: true,
        canvasMaxAreaInBytes: 64 * 1024 * 1024,
      })
      const loaded = await task.promise
      if (!cancelled) setPdf(loaded)
    }
    load().catch(failure => {
      if (!cancelled) setError(failure?.name === 'PasswordException'
        ? 'This PDF is password protected. Choose an unlocked copy.'
        : 'Could not open this PDF. Choose a valid PDF file.')
    })
    async function release() {
      await task?.destroy().catch(() => {})
      worker?.destroy()
      port?.terminate()
    }
    return () => {
      cancelled = true
      void release()
    }
  }, [file, format])

  if (error) return <p role="alert">{error}</p>
  if (!pdf && !image) return <p role="status">Opening preview…</p>
  return (
    <div className="file-media">
      <div className="file-media-controls">
        {pdf && <div>
          <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous page</button>
          <span aria-live="polite">{page} / {pdf.numPages}</span>
          <button type="button" disabled={page === pdf.numPages} onClick={() => setPage(page + 1)}>Next page</button>
        </div>}
        <div>
          <button type="button" aria-label="Zoom out" disabled={zoom <= 25} onClick={() => setZoom(zoom - 25)}>−</button>
          <button type="button" title="Reset zoom" onClick={() => setZoom(100)}>{zoom}%</button>
          <button type="button" aria-label="Zoom in" disabled={zoom >= 300} onClick={() => setZoom(zoom + 25)}>+</button>
        </div>
      </div>
      <div className="file-media-scroll" key={page} tabIndex={0}>
        <div style={{ width: zoom + '%', height: zoom + '%' }}>
          {pdf ? <PdfPage pdf={pdf} page={page} /> :
            <img src={image} alt={file.name} onError={() => setError('Could not display this image. Choose a valid image file.')} />}
        </div>
      </div>
    </div>
  )
}
