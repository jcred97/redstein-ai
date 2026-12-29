import type { LocalImageDraft } from '../../../bridge/attachments'
import { withEnglishOcr } from '../../../shared/englishOcr'
import { checkImageSize } from './imageHeader'

async function preparePrint({ image, width, height }: LocalImageDraft, signal: AbortSignal) {
  const scale = Math.min(2, 8192 / Math.max(width, height), Math.sqrt(16_000_000 / (width * height)))
  const canvas = document.createElement('canvas')
  const bitmap = await createImageBitmap(image)
  try {
    signal.throwIfAborted()
    if (bitmap.width !== width || bitmap.height !== height) throw new Error('Unexpected image dimensions.')
    canvas.width = Math.floor(width * scale)
    canvas.height = Math.floor(height * scale)
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Image conversion is unavailable.')
    context.fillStyle = 'white'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    signal.throwIfAborted()
    if (!png?.size || png.type !== 'image/png') throw new Error('Image conversion failed.')
    return png
  } finally {
    bitmap.close()
    canvas.width = 0
    canvas.height = 0
  }
}

export async function readPrintedText(file: LocalImageDraft, signal: AbortSignal): Promise<string> {
  signal.throwIfAborted()
  checkImageSize(file.width, file.height)
  const text = await withEnglishOcr(signal, async (worker, reading) => {
    const png = await preparePrint(file, reading)
    reading.throwIfAborted()
    const { data } = await worker.recognize(png, {}, { text: true })
    return data.text.trim()
  })
  signal.throwIfAborted()
  if (!/[\p{L}\p{N}]/u.test(text)) {
    throw new Error('No readable printed text found. Crop around the English text or try a clearer image.')
  }
  return text
}
