import {
  AlignmentType, CarriageReturn, Document, Footer, HeadingLevel, Packer, PageNumber,
  Paragraph, Tab, Table, TableCell, TableRow, TextRun, WidthType, type IRunOptions,
} from 'docx'
import type { ExportBlock, ExportDocument, ExportRun, ExportText } from './exportTypes'

const accent = '882F3D'
const blockIndent = 240

function wordText(text: string) {
  return text.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '�')
    .split(/(\r\n|[\n\r\t])/).map((part, index) => {
      if (index % 2 === 0) return part
      return part === '\t' ? new Tab() : new CarriageReturn()
    })
}

function wordRuns(value: ExportText, style: IRunOptions) {
  const runs: ExportRun[] = typeof value === 'string' ? [{ text: value }] : value
  return runs.map(run => new TextRun({
    ...style, children: wordText(run.text), strike: run.strike,
  }))
}

function blockContent(block: ExportBlock) {
  if (block.kind === 'table') {
    return new Table({
      width: { size: block.quoted ? 97 : 100, type: WidthType.PERCENTAGE },
      indent: block.quoted ? { size: blockIndent, type: WidthType.DXA } : undefined,
      margins: { top: 70, bottom: 70, left: 100, right: 100 },
      rows: block.rows.map((row, index) => new TableRow({
        tableHeader: index === 0,
        children: row.map(text => new TableCell({
          shading: index === 0 ? { fill: 'F4E9EB' } : undefined,
          children: [new Paragraph({
            spacing: { after: 0 },
            children: wordRuns(text, { bold: index === 0, italics: block.quoted }),
          })],
        })),
      })),
    })
  }

  const heading = block.kind === 'heading'
  const code = block.kind === 'code'
  const quote = block.kind === 'quote'
  return new Paragraph({
    heading: heading ? HeadingLevel.HEADING_2 : undefined,
    keepNext: heading,
    spacing: { before: heading ? 150 : 60, after: 100 },
    indent: quote || code ? { left: blockIndent } : undefined,
    shading: code ? { fill: 'F3F4F6' } : undefined,
    children: wordRuns(block.text, {
      bold: heading, italics: quote,
      font: code ? 'Consolas' : 'Calibri', size: heading ? 26 : code ? 19 : 22,
    }),
  })
}

export async function exportWord(doc: ExportDocument): Promise<Blob> {
  const children: (Paragraph | Table)[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      children: [new TextRun({ children: wordText(doc.title), color: '20232A', size: 40, bold: true })],
    }),
  ]
  for (const section of doc.sections) {
    if (section.heading) children.push(new Paragraph({
      heading: HeadingLevel.HEADING_1, keepNext: true, spacing: { before: 280, after: 100 },
      children: [
        new TextRun({ children: wordText(section.heading), color: accent, size: 26, bold: true }),
        new TextRun({ children: wordText(section.detail ? '    ' + section.detail : ''), color: '5F6570', size: 19 }),
      ],
    }))
    for (const block of section.blocks) children.push(blockContent(block))
  }
  const footer = new Footer({
    children: [new Paragraph({
      alignment: AlignmentType.RIGHT,
      children: [new TextRun({ children: ['Redstein    ', PageNumber.CURRENT, ' / ', PageNumber.TOTAL_PAGES], color: '5F6570', size: 18 })],
    })],
  })
  return Packer.toBlob(new Document({
    creator: 'Redstein', sections: [{ children, footers: { default: footer } }],
  }))
}
