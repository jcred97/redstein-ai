export type ExportRun = { text: string; strike?: boolean }
export type ExportText = string | ExportRun[]

export type ExportBlock =
  | { kind: 'paragraph' | 'heading' | 'quote'; text: ExportText }
  | { kind: 'code'; text: string }
  | { kind: 'table'; rows: ExportText[][] }

export type ExportDocument = {
  title: string
  messages: { author: string; time?: string; blocks: ExportBlock[] }[]
}
