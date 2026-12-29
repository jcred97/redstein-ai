import type { LocalImageDraft } from '../../../bridge/attachments'
import { checkImageSize, imageHeader } from './imageHeader'
import { readImageBytes } from './readImageBytes'

const maxBytes = 10 * 1024 * 1024
const conversionError = 'Could not prepare this image. Try a smaller copy or export it as PNG or JPEG.'

async function drawImage(
  canvas: HTMLCanvasElement, source: Blob, header: ReturnType<typeof imageHeader>, signal?: AbortSignal,
) {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(source, { imageOrientation: 'from-image' })
  } catch {
    signal?.throwIfAborted()
    throw new Error('Could not decode this image. Choose a valid PNG, JPEG or WebP file.')
  }
  try {
    signal?.throwIfAborted()
    const { width, height } = bitmap
    checkImageSize(width, height)
    const same = width === header.width && height === header.height
    const rotated = width === header.height && height === header.width
    if (!same && !rotated) throw new Error('The decoded image dimensions do not match the file. Export a new copy.')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { alpha: true })
    if (!context) throw new Error(conversionError)
    context.drawImage(bitmap, 0, 0)
  } finally {
    bitmap.close()
  }
}

export async function readLocalImage(file: File, mime: string, signal?: AbortSignal): Promise<LocalImageDraft> {
  signal?.throwIfAborted()
  if (file.size > maxBytes) throw new Error('Choose an image of 10 MiB or less.')
  const data = await readImageBytes(file, signal)
  signal?.throwIfAborted()
  if (data.byteLength !== file.size) throw new Error('The image changed while reading. Select the file again.')
  const header = imageHeader(new Uint8Array(data), mime)
  const canvas = document.createElement('canvas')
  try {
    await drawImage(canvas, new Blob([data], { type: mime }), header, signal)
    signal?.throwIfAborted()
    const type = mime === 'image/jpeg' ? 'image/jpeg' : 'image/png'
    const image = await new Promise<Blob | null>(resolve => {
      if (type === 'image/jpeg') canvas.toBlob(resolve, type, 0.95)
      else canvas.toBlob(resolve, type)
    })
    signal?.throwIfAborted()
    if (!image?.size || image.type !== type) throw new Error(conversionError)
    if (image.size > maxBytes) throw new Error('The converted image exceeds 10 MiB. Choose a smaller copy.')
    return { name: file.name, mime, size: file.size, image, width: canvas.width, height: canvas.height }
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}
