import { useReplyImage } from '../shared/hooks/useReplyImage'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Dialog } from '../shared/ui/Dialog'
import './ImageCanvas.css'

type Props = {
  pixels?: string[][]
  chatId: string
  imageTurn?: string
  title: string
  onClose: () => void
  onDirtyChange: (dirty: boolean) => void
}

export function ImageCanvas({ pixels, chatId, imageTurn, title, onClose, onDirtyChange }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { url, error } = useReplyImage(chatId, imageTurn)
  const [photo, setPhoto] = useState<HTMLImageElement>()
  const [history, setHistory] = useState<{ x: number; y: number; fill: string }[]>([])
  const [zoom, setZoom] = useState(0)
  const [size, setSize] = useState(1)
  const [color, setColor] = useState('#48c78e')
  const [tool, setTool] = useState<'Draw' | 'Erase' | null>(null)
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState(false)
  const columns = pixels?.[0].length ?? 64
  const rows = pixels?.length ?? 64
  const scale = (pixels ? Math.floor(1024 / Math.max(columns, rows)) : (photo?.naturalWidth || 512) / columns) * size
  const width = columns * scale
  const height = rows * scale
  const ready = !!pixels || !!photo
  const dirty = history.length > 0 || size !== 1

  useLayoutEffect(() => { onDirtyChange(dirty) }, [dirty, onDirtyChange])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3000)
    return () => clearTimeout(timer)
  }, [notice])

  useLayoutEffect(() => {
    const context = canvas.current?.getContext('2d')
    if (!context) return
    context.clearRect(0, 0, width, height)
    if (photo) context.drawImage(photo, 0, 0, width, height)
    pixels?.forEach((row, y) => row.forEach((fill, x) => {
      context.fillStyle = fill
      context.fillRect(x * scale, y * scale, scale, scale)
    }))
    for (const { x, y, fill } of history) {
      if (fill === 'transparent') context.clearRect(x * scale, y * scale, scale, scale)
      else {
        context.fillStyle = fill
        context.fillRect(x * scale, y * scale, scale, scale)
      }
    }
  }, [pixels, photo, history, width, height, scale])

  function paint(x: number, y: number) {
    if (!tool || !ready || !(x >= 0 && x < columns && y >= 0 && y < rows)) return
    const fill = tool === 'Erase' ? 'transparent' : color
    setHistory(previous => [...previous, { x, y, fill }])
  }

  async function exportImage(copy: boolean) {
    try {
      const image = canvas.current!
      const blob = await new Promise<Blob>((resolve, reject) =>
        image.toBlob(value => value ? resolve(value) : reject(), 'image/png'))
      if (copy) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
        setNotice('Image copied')
      } else {
        const link = document.createElement('a')
        link.download = pixels ? 'Redstein - Pixel art.png' : 'Redstein - Image.png'
        link.href = URL.createObjectURL(blob)
        try {
          link.click()
        } finally {
          window.setTimeout(() => URL.revokeObjectURL(link.href), 60000)
        }
      }
    } catch {
      setNotice(copy ? 'Could not copy image. Try Download PNG.' : 'Could not download image.')
    }
  }

  return (
    <aside className="image-canvas" aria-label="Image Canvas">
      <header>
        <strong title={title}>{title}</strong>
        <button type="button" aria-label="Close canvas" title="Close canvas"
          onClick={() => dirty ? setConfirm(true) : onClose()}>×</button>
      </header>
      <div className="image-controls">
        <span>Image</span>
        <select aria-label="Image zoom" value={zoom} onChange={event => setZoom(Number(event.target.value))}>
          <option value={0}>Fit</option>
          {[50, 100, 200].map(value => <option key={value} value={value}>{value}%</option>)}
        </select>
        <button type="button" disabled={!ready} onClick={() => void exportImage(true)}>Copy image</button>
        <button type="button" disabled={!ready} onClick={() => void exportImage(false)}>Download PNG</button>
      </div>
      <div className="image-stage">
        {url && <img hidden src={url} alt="" onLoad={event => setPhoto(event.currentTarget)}
          onError={() => setNotice('Could not display the saved image.')} />}
        {!ready && <span>{error || notice || 'Loading image...'}</span>}
        <canvas hidden={!ready} ref={canvas} width={width} height={height} role="img" aria-label={pixels ? "Pixel art" : "Generated image"} data-pixels={!!pixels}
          style={zoom ? { width: width * zoom / 100, height: height * zoom / 100 } : undefined}
          data-fit={!zoom} data-editing={!!tool}
          onClick={event => {
            const rect = event.currentTarget.getBoundingClientRect()
            paint(Math.floor((event.clientX - rect.left) * columns / rect.width),
              Math.floor((event.clientY - rect.top) * rows / rect.height))
          }} />
      </div>
      <div className="image-info" role="status">{notice || (ready && width + ' × ' + height + ' px · PNG')}</div>
      <footer>
        <input type="color" aria-label="Drawing color" value={color}
          onChange={event => { setColor(event.target.value); setTool('Draw') }} />
        {(['Draw', 'Erase'] as const).map(action => (
          <button key={action} type="button" aria-pressed={tool === action}
            onClick={() => setTool(tool === action ? null : action)}>{action}</button>
        ))}
        <button type="button" disabled={!history.length} onClick={() => setHistory(history.slice(0, -1))}>Undo</button>
        <select aria-label="Resize image" value={size} onChange={event => setSize(Number(event.target.value))}>
          {[1, 2, 3].map(value => <option key={value} value={value}>Resize {value}×</option>)}
        </select>
        <button type="button" disabled={!dirty} onClick={() => { setHistory([]); setSize(1) }}>Reset</button>
      </footer>
      {confirm && <Dialog className="delete-dialog" aria-labelledby="discard-pixel-art" onCancel={() => setConfirm(false)}>
        <h2 id="discard-pixel-art">Close edited image?</h2>
        <p>Download a PNG to keep your edits. The original reply will stay in the chat.</p>
        <footer>
          <button type="button" onClick={() => setConfirm(false)}>Keep editing</button>
          <button type="button" className="confirm-delete" onClick={onClose}>Discard edits</button>
        </footer>
      </Dialog>}
    </aside>
  )
}
