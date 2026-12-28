import { strToU8, zipSync } from 'fflate'
import { expect, test } from 'vitest'
import { readLocalDocx } from '../src/chat/attachments/localDocx'
import { exportWord } from '../src/documents/exportWord'

const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const paragraph = (text: string) => '<w:p><w:r><w:t>' + text + '</w:t></w:r></w:p>'
const documentXml = (body: string) => '<w:document xmlns:w="' + word + '"><w:body>' + body + '</w:body></w:document>'

function file(source: string, parts: Record<string, Uint8Array> = {}) {
  const zip = zipSync({ 'word/document.xml': strToU8(source), ...parts })
  return new File([new Uint8Array(zip)], 'plan.docx')
}

test('a Redstein Word export keeps body order, runs, breaks and table cell boundaries without the footer', async () => {
  const doc = await exportWord({
    title: 'Travel & meals',
    sections: [{ blocks: [
      { kind: 'paragraph', text: [{ text: 'Cebu ' }, { text: '<dock> 🚤' }] },
      { kind: 'table', rows: [['Day', 'Time'], ['Friday', '17:30']] },
      { kind: 'paragraph', text: 'Check\n\tgate' },
    ] }],
  })
  const result = await readLocalDocx(new File([doc], 'notes.docx'))
  expect(result).toBe('[DOCX body]\nTravel & meals\nCebu <dock> 🚤\nDay\tTime\nFriday\t17:30\nCheck\n\tgate')
})

test('only visible body text is included, excluding deleted text, field instructions and external targets', async () => {
  const xml = documentXml(`<w:p>
    <w:del><w:r><w:t>Was Monday</w:t></w:r></w:del>
    <w:moveFrom><w:r><w:t>Removed</w:t></w:r></w:moveFrom>
    <w:r><w:rPr><w:vanish/></w:rPr><w:t>Private note</w:t></w:r>
    <w:r><w:instrText>INCLUDETEXT "file:///unrelated"</w:instrText></w:r>
    <w:hyperlink><w:r><w:rPr><w:vanish w:val="0"/></w:rPr><w:t>Now</w:t><w:br/></w:r></w:hyperlink>
    <w:ins><w:r><w:t>Friday</w:t></w:r></w:ins></w:p>
    <w:tbl><w:tr><w:trPr><w:del/></w:trPr><w:tc>${paragraph('Deleted row')}</w:tc></w:tr></w:tbl>`)
  await expect(readLocalDocx(file(xml, {
    'word/header1.xml': strToU8(paragraph('Header')),
    'word/_rels/document.xml.rels': strToU8('<Relationship Target="https://example.com/" TargetMode="External"/>'),
  }))).resolves.toBe('[DOCX body]\nNow\nFriday')
})

test('rejects unreadable content instead of quietly sending the legible portion', async () => {
  const image = documentXml('<w:p><w:r><w:drawing/></w:r></w:p>')
  await expect(readLocalDocx(file(image))).rejects.toThrow(/images or scans/)
  const partial = documentXml(paragraph('First') + '<w:altChunk/>')
  await expect(readLocalDocx(file(partial))).rejects.toThrow(/cannot be read/)
  const styles = '<w:styles xmlns:w="' + word + '"><w:style><w:rPr><w:vanish/></w:rPr></w:style></w:styles>'
  await expect(readLocalDocx(file(documentXml(paragraph('Hidden')), {
    'word/styles.xml': strToU8(styles),
  }))).rejects.toThrow(/hidden text styles/)
})

test('rejects locked, malformed or non-Word data and XML declarations with a DTD', async () => {
  const ole = new File([new Uint8Array([208, 207, 17, 224, 161, 177, 26, 225])], 'locked.docx')
  await expect(readLocalDocx(ole)).rejects.toThrow(/password-protected/)
  const xml = documentXml(paragraph('Body'))
  for (const invalid of [file('<bad>'), file(xml.replace(word, 'urn:other')), file('<!DOCTYPE document>' + xml)]) {
    await expect(readLocalDocx(invalid)).rejects.toThrow(/valid, unlocked/)
  }
})

test('counts Unicode characters and the source label and bounds decompressed XML', async () => {
  const content = '🌟'.repeat(100_000 - '[DOCX body]\n'.length)
  await expect(readLocalDocx(file(documentXml(paragraph(content))))).resolves.toBe('[DOCX body]\n' + content)
  await expect(readLocalDocx(file(documentXml(paragraph(content + '!'))))).rejects.toThrow(/100,000/)
  await expect(readLocalDocx(file('a'.repeat(4 * 1024 * 1024 + 1)))).rejects.toThrow(/smaller copy/)
})
