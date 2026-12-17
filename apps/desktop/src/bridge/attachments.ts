export type Attachment = { name: string; mime: string; size: number; data: string }
export type AttachmentInfo = Omit<Attachment, 'data'>
