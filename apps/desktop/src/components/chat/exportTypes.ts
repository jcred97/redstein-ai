export type ExportBlock =
  | { kind: 'paragraph' | 'heading' | 'code' | 'quote'; text: string }
  | { kind: 'table'; rows: string[][] }

export type ExportDocument = {
  title: string
  messages: { author: string; time?: string; blocks: ExportBlock[] }[]
}
