import { strFromU8, unzipSync } from 'fflate'
import { expect, test } from 'vitest'
import { markdownBlocks } from '../src/documents/markdownBlocks'
import { exportWord } from '../src/documents/exportWord'

async function readWord(file: Blob) {
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
  const files = unzipSync(new Uint8Array(bytes))
  const xml = new DOMParser().parseFromString(strFromU8(files['word/document.xml']), 'application/xml')
  expect(xml.querySelector('parsererror')).toBeNull()
  return { files, xml }
}

test('Word exports ordered messages, editable tables, code formatting and literal user text', async () => {
  const file = await exportWord({
    title: 'Cebu & Manila',
    sections: [
      { heading: 'You', detail: '9:05 AM', blocks: [{ kind: 'paragraph', text: 'Compare <options> 📋' }] },
      { heading: 'Redstein', blocks: [
        { kind: 'heading', text: 'Budget' },
        { kind: 'table', rows: [['Item', 'Cost'], ['Hotel', '₱4,500']] },
        { kind: 'code', text: 'if cost < 5000:\r\n\tprint("Yes")' },
        { kind: 'quote', text: 'Notes\u0000end' },
      ] },
    ],
  })
  expect(file.type).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  const { files, xml } = await readWord(file)
  expect(xml.documentElement.textContent).toContain('Cebu & ManilaYou    9:05 AMCompare <options> 📋RedsteinBudget')
  expect(xml.getElementsByTagName('w:tbl')[0].textContent).toBe('ItemCostHotel₱4,500')
  expect(xml.getElementsByTagName('w:cr')).toHaveLength(1)
  expect(xml.getElementsByTagName('w:tab')).toHaveLength(1)
  expect(xml.documentElement.textContent).toContain('if cost < 5000:print("Yes")Notes�end')
  expect(strFromU8(files['word/footer1.xml'])).toContain('NUMPAGES')
})

test('Word keeps a quoted table editable and indented between quoted paragraphs', async () => {
  const blocks = markdownBlocks('> Menu\n>\n> | Item | Price |\n> | --- | --- |\n> | Tea | 50 |\n>\n> End')
  const file = await exportWord({ title: 'Prices', sections: [{ heading: 'Redstein', blocks }] })
  const { xml } = await readWord(file)
  const rows = Array.from(xml.getElementsByTagName('w:tr'), row =>
    Array.from(row.getElementsByTagName('w:tc'), cell => cell.textContent),
  )
  expect(rows).toEqual([['Item', 'Price'], ['Tea', '50']])
  const table = xml.getElementsByTagName('w:tbl')[0]
  expect(table.previousElementSibling?.textContent).toBe('Menu')
  expect(table.nextElementSibling?.textContent).toBe('End')
  expect(Number(table.getElementsByTagName('w:tblInd')[0]?.getAttribute('w:w'))).toBeGreaterThan(0)
})

test('Word strikes only deleted reply text in paragraphs and tables and numbers notes per reply', async () => {
  const literal = 'Compare ~~old~~ and new[^price]'
  const file = await exportWord({
    title: 'Budget',
    sections: [
      { heading: 'You', blocks: [{ kind: 'paragraph', text: literal }] },
      { heading: 'Redstein', blocks: markdownBlocks([
        'Price ~~500~~ 300[^price]',
        '| Item | Cost |\n| --- | --- |\n| Hotel | ~~200~~ 150[^price] |',
        '[^price]: Note about prices.',
      ].join('\n\n')) },
      { heading: 'Redstein', blocks: markdownBlocks('Total[^tax]\n\n[^tax]: Note about tax.') },
    ],
  })
  const { xml } = await readWord(file)
  const struck = Array.from(xml.getElementsByTagName('w:r')).filter(run => {
    const strike = run.getElementsByTagName('w:strike')[0]
    return strike && !['false', '0', 'off'].includes(strike.getAttribute('w:val') ?? '')
  })
  expect(struck.map(run => run.textContent)).toEqual(['500', '200'])
  expect(xml.getElementsByTagName('w:tbl')[0].contains(struck[1])).toBe(true)
  const paragraphs = Array.from(xml.getElementsByTagName('w:p'))
  expect(paragraphs.map(p => p.textContent)).toEqual([
    'Budget', 'You', literal, 'Redstein', 'Price 500 300[1]',
    'Item', 'Cost', 'Hotel', '200 150[1]', 'Notes', '[1] Note about prices.',
    'Redstein', 'Total[1]', 'Notes', '[1] Note about tax.',
  ])
  for (const heading of paragraphs.filter(p => p.textContent === 'Notes')) {
    expect(heading.getElementsByTagName('w:pStyle')[0]?.getAttribute('w:val')).toMatch(/^Heading/)
  }
})
