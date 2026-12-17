export type ExportRun = { text: string; strike?: boolean }
export type ExportText = string | ExportRun[]

export type ExportBlock =
  | { kind: 'paragraph' | 'heading' | 'quote'; text: ExportText }
  | { kind: 'code'; text: string }
  | { kind: 'table'; rows: ExportText[][]; quoted?: boolean }

export type ExportDocument = {
  title: string
  sections: { heading?: string; detail?: string; blocks: ExportBlock[] }[]
}
