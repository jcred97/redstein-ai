import { strFromU8, unzipSync } from 'fflate'
import { expect, test } from 'vitest'
import { exportWord } from '../src/components/chat/exportWord'

test('Word exports ordered messages, editable tables, code formatting and literal user text', async () => {
  const file = await exportWord({
    title: 'Cebu & Manila',
    messages: [
      { author: 'You', time: '9:05 AM', blocks: [{ kind: 'paragraph', text: 'Compare <options> 📋' }] },
      { author: 'Redstein', blocks: [
        { kind: 'heading', text: 'Budget' },
        { kind: 'table', rows: [['Item', 'Cost'], ['Hotel', '₱4,500']] },
        { kind: 'code', text: 'if cost < 5000:\r\n\tprint("Yes")' },
        { kind: 'quote', text: 'Notes\u0000end' },
      ] },
    ],
  })
  expect(file.type).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document')
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
  const files = unzipSync(new Uint8Array(bytes))
  const xml = new DOMParser().parseFromString(strFromU8(files['word/document.xml']), 'application/xml')
  expect(xml.querySelector('parsererror')).toBeNull()
  expect(xml.documentElement.textContent).toContain('Cebu & ManilaYou    9:05 AMCompare <options> 📋RedsteinBudget')
  expect(xml.getElementsByTagName('w:tbl')[0].textContent).toBe('ItemCostHotel₱4,500')
  expect(xml.getElementsByTagName('w:cr')).toHaveLength(1)
  expect(xml.getElementsByTagName('w:tab')).toHaveLength(1)
  expect(xml.documentElement.textContent).toContain('if cost < 5000:print("Yes")Notes�end')
  expect(strFromU8(files['word/footer1.xml'])).toContain('NUMPAGES')
})
