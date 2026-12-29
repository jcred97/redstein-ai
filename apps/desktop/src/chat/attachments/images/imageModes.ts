import type { DraftAttachment, LocalImageDraft } from '../../../bridge/attachments'
import { combineAttachments } from '../attachmentFiles'

export function imageModes(files: DraftAttachment[] = []) {
  const images = files.filter((file): file is LocalImageDraft => 'image' in file && !('forChatGPT' in file))
  return {
    hasImages: images.length > 0,
    requireVision: images.some(file => file.printedText === undefined),
    needsReview: images.some(file => file.printedText !== undefined && !file.printedText?.trim()),
    hasPrintedText: images.some(file => typeof file.printedText === 'string'),
  }
}

export function changeImageMode(files: DraftAttachment[], file: LocalImageDraft, printedText: string | null | undefined) {
  if (!files.includes(file)) throw new Error('Reopen the current image preview to continue.')
  const next = files.map(item => item === file ? { ...file, printedText } : item)
  return combineAttachments([], next, 'local')
}
