import { expect, test } from 'vitest'
import { exportPdf } from '../src/components/chat/exportPdf'

test('chat PDF preserves speaker order, formatted blocks and content across pages', async () => {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const file = await exportPdf({
    title: 'Cebu weekend',
    messages: [
      { author: 'You', time: '8:30 AM', blocks: [{ kind: 'paragraph', text: 'Budget for two?' }] },
      { author: 'Redstein', blocks: [
        { kind: 'heading', text: 'Weekend plan' },
        { kind: 'quote', text: 'Start early.' },
        { kind: 'table', rows: [['Item', 'Amount'], ['Hotel', '₱4,500'], ['X'.repeat(250), 'Total']] },
        { kind: 'table', rows: [['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven']] },
        { kind: 'code', text: 'const cost = 4500\n'.repeat(90) + 'Z'.repeat(500) + '\nreturn cost' },
      ] },
    ],
  })
  expect(file.type).toBe('application/pdf')
  const data = await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
  const task = getDocument({ data, useSystemFonts: false })
  try {
    const pdf = await task.promise
    expect(pdf.numPages).toBeGreaterThan(1)
    let text = ''
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber)
      const content = await page.getTextContent()
      text += content.items.map(item => 'str' in item ? item.str : '').join(' ')
    }
    expect(text.replace(/\s+/g, ' ')).toContain(
      'Cebu weekend You 8:30 AM Budget for two? Redstein Weekend plan Start early. Item Amount Hotel ₱4,500',
    )
    expect(text).toContain('Total')
    expect(text).toContain('Seven')
    expect(text.match(/Z/g)?.length).toBe(500)
    expect(text).toContain('return cost')
  } finally {
    await task.destroy()
  }
})
