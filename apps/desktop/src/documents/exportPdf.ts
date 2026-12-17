import type { Content, ContentText } from 'pdfmake/interfaces'
import type { ExportBlock, ExportDocument, ExportText } from './exportTypes'

const accent = '#902f40'
const muted = '#525865'
const quoteStyle = { italics: true, color: muted, marginLeft: 12 }

function inline(value: ExportText, longToken?: RegExp): string | ContentText[] {
  const wrap = (text: string) => longToken ? text.replace(longToken, '$&\u200b') : text
  if (typeof value === 'string') return wrap(value)
  return value.map<ContentText>(({ text, strike }) => strike
    ? { text: wrap(text), decoration: 'lineThrough' }
    : { text: wrap(text) })
}

function wideRow(row: ExportText[]): Content {
  if (row.every(cell => typeof cell === 'string')) return row.join('  |  ')
  const parts: Content[] = []
  for (const [index, cell] of row.entries()) {
    if (index) parts.push('  |  ')
    const value = inline(cell)
    if (typeof value === 'string') parts.push(value)
    else parts.push(...value)
  }
  return parts
}

function table(rows: ExportText[][]): Content {
  const columns = rows.reduce((max, row) => Math.max(max, row.length), 0)
  if (!columns) return ''
  if (columns > 6) {
    return rows.map((row, index) => ({
      text: wideRow(row), bold: index === 0, marginBottom: 6, fontSize: 10,
    }))
  }

  const tokenLimit = Math.floor(40 / columns)
  const longToken = new RegExp(`\\S{${tokenLimit}}(?=\\S)`, 'gu')
  return {
    table: {
      widths: Array(columns).fill('*'),
      headerRows: rows[0].every(cell => {
        const text = typeof cell === 'string' ? cell : cell.map(run => run.text).join('')
        return text.length < 200 && !/[\r\n]/.test(text)
      }) ? 1 : 0,
      body: rows.map((row, index) => Array.from({ length: columns }, (_, column) => ({
        text: inline(row[column] ?? '', longToken),
        bold: index === 0,
        fillColor: index === 0 ? '#eee9ea' : undefined,
      }))),
    },
    layout: 'lightHorizontalLines', fontSize: 10, marginBottom: 8,
  }
}

function blockContent(block: ExportBlock): Content {
  switch (block.kind) {
    case 'table': {
      const content = table(block.rows)
      return block.quoted ? { stack: [content], ...quoteStyle } : content
    }
    case 'heading': return { text: inline(block.text), bold: true, fontSize: 14, margin: [0, 6, 0, 5] }
    case 'code': return {
      text: block.text.replaceAll('\t', '    '), fontSize: 9, preserveLeadingSpaces: true,
      background: '#f0f2f5', margin: [10, 2, 0, 8],
    }
    case 'quote': return { text: inline(block.text), ...quoteStyle, marginBottom: 8 }
    case 'paragraph': return { text: inline(block.text), marginBottom: 8 }
  }
}

export async function exportPdf(doc: ExportDocument): Promise<Blob> {
  const [{ default: pdfMake }, { default: fonts }] = await Promise.all([
    import('pdfmake/build/pdfmake'), import('pdfmake/build/vfs_fonts'),
  ])
  pdfMake.addVirtualFileSystem(fonts)
  const content: Content[] = [{ text: doc.title, fontSize: 22, bold: true, marginBottom: 8 }]
  for (const section of doc.sections) {
    if (section.heading) content.push({
      text: [
        { text: section.heading, bold: true, color: accent, fontSize: 12 },
        { text: section.detail ? '   ' + section.detail : '', color: muted, fontSize: 9 },
      ],
      margin: [0, 10, 0, 5],
    })
    for (const block of section.blocks) content.push(blockContent(block))
  }
  return pdfMake.createPdf({
    info: { title: doc.title, author: 'Redstein' },
    pageSize: 'A4', pageMargins: [48, 44, 48, 52],
    defaultStyle: { fontSize: 11, lineHeight: 1.2, color: '#222632' },
    content,
    footer: (page, pages) => ({
      text: `Redstein   ·   ${page} / ${pages}`, color: muted, fontSize: 9, alignment: 'center', marginTop: 14,
    }),
  }).getBlob()
}
