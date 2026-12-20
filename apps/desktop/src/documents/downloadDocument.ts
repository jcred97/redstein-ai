import { exportMarkdown } from './exportMarkdown'
import { markdownBlocks } from './markdownBlocks'
import type { ExportDocument } from './exportTypes'

export type ExportFormat = 'docx' | 'pdf' | 'md'
type Section = { heading?: string; detail?: string; body: string; plain?: boolean }
export type DocumentSource = { title: string; sections: Section[] }

async function generate(title: string, sections: Section[], format: ExportFormat) {
  if (format === 'md') {
    const parts = sections.map(({ heading, detail, body }) =>
      heading ? '## ' + heading + (detail ? ' · ' + detail : '') + '\n\n' + body : body
    )
    const literalTitle = title.replace(/[\\`*_~[\]<>#&]/g, '\\$&')
    return exportMarkdown(['# ' + literalTitle, ...parts])
  }
  const document: ExportDocument = {
    title,
    sections: sections.map(({ heading, detail, body, plain }) => ({
      heading, detail,
      blocks: plain ? [{ kind: 'paragraph', text: body }] : markdownBlocks(body),
    })),
  }
  if (format === 'pdf') return (await import('./exportPdf')).exportPdf(document)
  return (await import('./exportWord')).exportWord(document)
}

function filename(title: string, format: ExportFormat) {
  const safe = title.replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '-').trim()
  const stem = Array.from(safe).slice(0, 80).join('').replace(/[. ]+$/, '') || 'Chat'
  return 'Redstein - ' + stem + '.' + format
}

export async function downloadDocument({ title, sections }: DocumentSource, format: ExportFormat, signal?: AbortSignal) {
  signal?.throwIfAborted()
  const blob = await generate(title, sections, format)
  signal?.throwIfAborted()
  const link = document.createElement('a')
  link.download = filename(title, format)
  link.href = URL.createObjectURL(blob)
  document.body.appendChild(link)
  try {
    link.click()
  } finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  }
}
