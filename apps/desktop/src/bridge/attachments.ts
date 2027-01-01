export type Attachment = { name: string; mime: string; size: number; data: string }
export type AttachmentInfo = Omit<Attachment, 'data'>
export type SentFilePreview = AttachmentInfo & { image?: Blob; textOnly?: boolean }

export type SheetSelection = {
  sheet: string
  range: string
  rows: (string | null | { number: string })[][]
}
export type SheetAttachment = AttachmentInfo & { selection: SheetSelection }
export type SheetPreview = { text: string; total?: string }
export type SheetDraft = SheetAttachment & { preview: SheetPreview }
export type SheetSummary = { name: string; sheet: string; range: string; total?: string }

type FileAttachment = Attachment | (AttachmentInfo & { extractedText: string })
export type LocalAttachment = FileAttachment | SheetAttachment | (AttachmentInfo & (
  { image: Uint8Array } | { printedText: string }
))
export type LocalImageDraft = AttachmentInfo & {
  image: Blob
  width: number
  height: number
  printedText?: string | null
}
export type ChatGPTImageDraft = LocalImageDraft & { forChatGPT: true; printedText?: never }
export type ChatGPTImage = AttachmentInfo & { mime: 'image/png' | 'image/jpeg'; image: Uint8Array }
export type DraftAttachment = FileAttachment | SheetDraft | LocalImageDraft | ChatGPTImageDraft
