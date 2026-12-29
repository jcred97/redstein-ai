import type { DraftAttachment } from '../../bridge/attachments'

const list = new Intl.ListFormat('en')

function includedContent(file: DraftAttachment) {
  if ('selection' in file) return 'selected spreadsheet ranges'
  if ('extractedText' in file) return 'extracted document text'
  if ('data' in file) return 'text file contents'
  return file.printedText === undefined ? 'images set to Understand image' : 'approved text from images marked Text only'
}

export function localFileNotice(files: DraftAttachment[]) {
  const [first] = files
  if (!first) return
  const content = new Set(files.map(includedContent))
  if (content.size > 1 || 'selection' in first) {
    const included = list.format(['file names', ...content])
    return `The local model receives ${included} for one message. Saved replies may quote the files.`
  }
  if ('image' in first) {
    return first.printedText === undefined
      ? 'The local model uses these images for one message. Redstein saves only your question and reply. Open an image to choose Read printed text.'
      : 'Only file names and approved text go to the local model for this message. Saved replies may quote the text.'
  }
  if ('extractedText' in first) return 'Only file names and text go to the local model for one message. Preview the text before sending. Saved replies may quote it.'
  return 'Files stay on this PC for one message. Redstein saves only your question and reply. Reattach the files to use them again.'
}
