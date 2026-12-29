import type { DraftAttachment, LocalAttachment } from '../../bridge/attachments'
import { readImageBytes } from './images/readImageBytes'

export async function localPayload(files: DraftAttachment[], signal: AbortSignal) {
  const payload: LocalAttachment[] = []
  for (const file of files) {
    const { name, mime, size } = file
    if ('image' in file) {
      const image = new Uint8Array(await readImageBytes(file.image, signal))
      signal.throwIfAborted()
      if (!image.byteLength || image.byteLength !== file.image.size) throw new Error('Image unavailable')
      payload.push({ name, mime, size, image })
    } else if ('selection' in file) {
      payload.push({ name, mime, size, selection: file.selection })
    } else {
      payload.push(file)
    }
  }
  return payload
}
