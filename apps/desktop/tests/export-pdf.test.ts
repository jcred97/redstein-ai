import { expect, test, vi } from 'vitest'
import { markdownBlocks } from '../src/documents/markdownBlocks'
import { exportPdf } from '../src/documents/exportPdf'

async function readPdf(file: Blob) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const data = await new Promise<Uint8Array>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer))
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
  return getDocument({ data, useSystemFonts: false })
}

test('PDF aligns quoted table cells in two distinct rows and columns', async () => {
  const blocks = markdownBlocks('> | Item | Price |\n> | --- | --- |\n> | Tea | 50 |')
  const file = await exportPdf({ title: 'Prices', sections: [{ heading: 'Redstein', blocks }] })
  const task = await readPdf(file)
  try {
    const pdf = await task.promise
    const page = await pdf.getPage(1)
    const { items } = await page.getTextContent()
    const labels = ['Prices', 'Item', 'Price', 'Tea', '50']
    const text = items.filter(item => 'str' in item).filter(item => labels.includes(item.str))
    expect(text.map(item => item.str)).toEqual(labels)
    const [title, item, price, tea, amount] = text.map(item => ({ x: item.transform[4], y: item.transform[5] }))
    expect(item.x).toBeGreaterThan(title.x)
    expect(price.x).toBeGreaterThan(item.x)
    expect(price.y).toBeCloseTo(item.y)
    expect(tea.y).toBeLessThan(item.y)
    expect(tea.x).toBeCloseTo(item.x)
    expect(amount.x).toBeCloseTo(price.x)
    expect(amount.y).toBeCloseTo(tea.y)
  } finally {
    await task.destroy()
  }
})

test('PDF strikes only deleted text in paragraphs, table cells and wide rows', async () => {
  const { default: pdfMake } = await import('pdfmake/build/pdfmake')
  const render = pdfMake.createPdf.bind(pdfMake)
  const createPdf = vi.spyOn(pdfMake, 'createPdf').mockImplementation(doc =>
    render({ ...doc, content: structuredClone(doc.content) }),
  )
  try {
    const blocks = markdownBlocks([
      'Keep ~~old~~ new',
      '| Item | Price |\n| --- | --- |\n| ~~Bus~~ Train | 20 |',
      '| A | B | C | D | E | F | G |\n| --- | --- | --- | --- | --- | --- | --- |\n| ~~Air~~ | B | C | D | E | F | G |',
    ].join('\n\n'))
    await exportPdf({ title: 'Changes', sections: [{ heading: 'Redstein', blocks }] })
    const struck = (text: string) => expect.objectContaining({ text, decoration: 'lineThrough' })
    const { content } = createPdf.mock.calls[0][0]
    expect(content).toMatchObject([
      {}, {},
      expect.objectContaining({ text: [{ text: 'Keep ' }, struck('old'), { text: ' new' }] }),
      { table: { body: [[{}, {}], [{ text: expect.arrayContaining([struck('Bus')]) }, {}]] } },
      [{}, { text: expect.arrayContaining([struck('Air')]) }],
    ])
  } finally {
    createPdf.mockRestore()
  }
})

test('chat PDF preserves speaker order, formatted blocks and content across pages', async () => {
  const file = await exportPdf({
    title: 'Cebu weekend',
    sections: [
      { heading: 'You', detail: '8:30 AM', blocks: [{ kind: 'paragraph', text: 'Budget for two?' }] },
      { heading: 'Redstein', blocks: [
        { kind: 'heading', text: 'Weekend plan' },
        { kind: 'quote', text: 'Start early.' },
        { kind: 'table', rows: [['Item', 'Amount'], ['Hotel', '₱4,500'], ['X'.repeat(250), 'Total']] },
        { kind: 'table', rows: [['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven']] },
        { kind: 'code', text: 'const cost = 4500\n'.repeat(90) + 'Z'.repeat(500) + '\nreturn cost' },
        ...markdownBlocks('Fare[^fare] and tax[^fare].\n\n[^fare]: Note about the fare.'),
      ] },
    ],
  })
  expect(file.type).toBe('application/pdf')
  const task = await readPdf(file)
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
    expect(text.replace(/\s+/g, '')).toContain('Fare[1]andtax[1].Notes[1]Noteaboutthefare.')
  } finally {
    await task.destroy()
  }
})
