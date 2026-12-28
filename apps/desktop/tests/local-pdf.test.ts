import { expect, test } from 'vitest'
import { readLocalPdf } from '../src/chat/attachments/localPdf'
import { makePdf } from './pdfFile'

test('local PDF text preserves page labels, line breaks, order and accents', async () => {
  const file = await makePdf({
    content: ['First delivery\nCafé 14:30', { text: 'Later delivery 16:15', pageBreak: 'before' }],
  })
  await expect(readLocalPdf(file)).resolves.toBe('[PDF page 1]\nFirst delivery\nCafé 14:30\n\n[PDF page 2]\nLater delivery 16:15')
})

test('a scanned or blank page blocks the entire PDF and identifies the affected page', async () => {
  const file = await makePdf({
    content: ['First page', { canvas: [{ type: 'rect', x: 10, y: 10, w: 20, h: 20 }], pageBreak: 'before' }],
  })
  await expect(readLocalPdf(file)).rejects.toThrow(/page 2 has no selectable text.*blank or scanned.*paste/)
})

test('local PDF errors distinguish a broken file, password protection and copying restrictions', async () => {
  await expect(readLocalPdf(new File(['unreadable'], 'broken.pdf'))).rejects.toThrow(/valid PDF/)
  const locked = await makePdf({ content: 'Encrypted', userPassword: 'sample' })
  await expect(readLocalPdf(locked)).rejects.toThrow(/password protected.*unlocked/)
  const restricted = await makePdf({ content: 'Locked', ownerPassword: 'sample', permissions: { copying: false } })
  await expect(readLocalPdf(restricted)).rejects.toThrow(/restricts copying/)
})

test('local PDF extraction rejects excessive page counts and text instead of truncating', async () => {
  const many = await makePdf({
    content: Array.from({ length: 101 }, (_, i) => ({ text: 'Page', pageBreak: i ? 'before' : undefined })),
  })
  await expect(readLocalPdf(many)).rejects.toThrow(/100 pages.*Export fewer/)
  const large = await makePdf({ content: ('a'.repeat(63) + '\n').repeat(1_563) })
  await expect(readLocalPdf(large)).rejects.toThrow(/100,000 characters.*Export fewer/)
})
