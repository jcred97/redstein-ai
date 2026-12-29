import type { ChatGPTImage, DraftAttachment } from '../../../bridge/attachments'
import { readImageBytes } from './readImageBytes'

export async function chatGPTImagePayload(files: DraftAttachment[], signal: AbortSignal) {
  const images: ChatGPTImage[] = []
  for (const file of files) {
    if (!('forChatGPT' in file) || file.printedText !== undefined) throw new Error('Choose images for ChatGPT.')
    const mime = file.image.type
    if (mime !== 'image/png' && mime !== 'image/jpeg') throw new Error('Invalid image format.')
    const name = file.name.replace(/\.webp$/i, '.png')
    const image = new Uint8Array(await readImageBytes(file.image, signal))
    signal.throwIfAborted()
    if (!image.byteLength || image.byteLength !== file.image.size) throw new Error('Image unavailable.')
    images.push({ name, mime, size: image.byteLength, image })
  }
  return images
}
