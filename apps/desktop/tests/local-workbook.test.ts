import { strToU8, zipSync } from 'fflate'
import { expect, test } from 'vitest'
import { readWorkbook } from '../src/chat/attachments/spreadsheets/readWorkbook'

const csv = (text: string) => new File([text], 'sample.CSV')
const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main'
const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'

function workbook(rows: string, columns = '', styles = '', suffix = '') {
  const parts: Record<string, Uint8Array> = {
    'xl/workbook.xml': strToU8(`<workbook xmlns="${ns}" xmlns:r="${rel}"><sheets>
      <sheet name="Costs" sheetId="1" r:id="a"/>
      <sheet name="Private" sheetId="2" r:id="b" state="veryHidden"/>
    </sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
      <Relationship Id="a" Type="${rel}/worksheet" Target="/xl/worksheets/sheet1.xml"/>
      <Relationship Id="b" Type="${rel}/worksheet" Target="worksheets/sheet2.xml"/>
    </Relationships>`),
    'xl/worksheets/sheet1.xml': strToU8(`<worksheet xmlns="${ns}">${columns}<sheetData>${rows}</sheetData>${suffix}</worksheet>`),
    'xl/worksheets/sheet2.xml': strToU8(`<worksheet xmlns="${ns}"><sheetData>
      <row r="1"><c r="A1"><v>531</v></c></row></sheetData></worksheet>`),
  }
  if (styles) parts['xl/styles.xml'] = strToU8(`<styleSheet xmlns="${ns}">${styles}</styleSheet>`)
  return new File([new Uint8Array(zipSync(parts))], 'costs.xlsx')
}

test('CSV preserves coordinates, quoted line breaks, empty cells and literal decimals', async () => {
  const { sheets: [sheet] } = await readWorkbook(csv('\ufeff"Line, one",Cost,Code\r\n"Café\r\n⚓",-0.010,001\r\n\r\n+2.50, =1+1\r\n'))
  expect(sheet).toMatchObject({ name: 'CSV', rows: 4, columns: 3 })
  expect(sheet.cell(1, 1)).toEqual({ kind: 'text', value: 'Line, one' })
  expect(sheet.cell(2, 1)).toEqual({ kind: 'text', value: 'Café\r\n⚓' })
  expect(sheet.cell(2, 2)).toEqual({ kind: 'number', value: '-0.010' })
  expect(sheet.cell(2, 3)).toEqual({ kind: 'text', value: '001' })
  expect(sheet.cell(3, 2)).toEqual({ kind: 'blank' })
  expect(sheet.cell(4, 1)).toEqual({ kind: 'number', value: '+2.50' })
  expect(sheet.cell(4, 2)).toEqual({ kind: 'uncached' })
  expect(sheet.cell(4, 3)).toEqual({ kind: 'blank' })
  expect(sheet.cell(5, 1)).toEqual({ kind: 'unsupported' })
})

test('oversized text cells are unavailable in both formats without clipping their values', async () => {
  const large = 'a'.repeat(32_768)
  const file = workbook('<row r="1"><c r="A1" t="inlineStr"><is><t>' + large + '</t></is></c>' +
    '<c r="B1" t="inlineStr"><is><t>Visible</t></is></c></row>')
  for (const source of [csv(large + ',Visible'), file]) {
    const { sheets: [sheet] } = await readWorkbook(source)
    expect(sheet.cell(1, 1)).toEqual({ kind: 'unsupported' })
    expect(sheet.cell(1, 2)).toEqual({ kind: 'text', value: 'Visible' })
  }
})

test('refuses malformed, empty or oversized CSVs and cancelled reads', async () => {
  await expect(readWorkbook(csv('"incomplete,1'))).rejects.toThrow(/quotes/)
  await expect(readWorkbook(csv(' ,\n,'))).rejects.toThrow(/no values/)
  await expect(readWorkbook(new File([new Uint8Array([255])], 'bad.csv'))).rejects.toThrow(/UTF-8/)
  await expect(readWorkbook(csv('x,'.repeat(256)))).rejects.toThrow(/256 columns/)
  await expect(readWorkbook(csv('x\n'.repeat(10_001)))).rejects.toThrow(/10,000 rows/)
  const controller = new AbortController()
  const result = readWorkbook(csv('Book,2'), controller.signal)
  controller.abort()
  await expect(result).rejects.toMatchObject({ name: 'AbortError' })
})

test('real XLSX keeps visible sheets, literal types and values beyond the viewer preview', async () => {
  const { default: write } = await import('write-excel-file/node')
  const content = await write([
    { sheet: 'Orders', data: [
      ['Café', null, '16', { type: Number, value: 15.25, format: '0.00' }],
      [{ type: Date, value: new Date(2026, 1, 1), format: 'yyyy-mm-dd' }, { type: Number, value: 0.25, format: '0%' }],
    ] },
    { sheet: 'Other', data: Array.from({ length: 201 }, (_, index) => [index]) },
  ]).toBuffer()
  const { sheets } = await readWorkbook(new File([new Uint8Array(content)], 'file.xlsx'))
  expect(sheets.map(s => s.name)).toEqual(['Orders', 'Other'])
  expect(sheets[0].cell(1, 1)).toEqual({ kind: 'text', value: 'Café' })
  expect(sheets[0].cell(1, 2)).toEqual({ kind: 'blank' })
  expect(sheets[0].cell(1, 3)).toEqual({ kind: 'text', value: '16' })
  expect(sheets[0].cell(1, 4)).toEqual({ kind: 'number', value: '15.25' })
  expect(sheets[0].cell(2, 1)).toEqual({ kind: 'unsupported' })
  expect(sheets[0].cell(2, 2)).toEqual({ kind: 'unsupported' })
  expect(sheets[1].cell(201, 1)).toEqual({ kind: 'number', value: '200' })
})

test('XLSX masks hidden sheets, rows, columns, styles and non-leading merged cells', async () => {
  const file = workbook(`
    <row r="1"><c r="A1" t="inlineStr"><is><r><t>Cost</t></r><r><t>s</t></r></is></c>
      <c r="B1"><v>9</v></c><c r="C1"><v>8</v></c><c r="D1" s="1"><v>7</v></c>
      <c r="E1" s="2"><v>6</v></c><c r="F1"><v>5</v></c><c r="G1"><v>4</v></c></row>
    <row r="2" hidden="true"><c r="A2"><v>3</v></c></row>
    <row r="3" ht="0"><c r="A3"><v>2</v></c></row>`,
  '<cols><col min="2" max="2" hidden="1"/><col min="3" max="3" width="0"/></cols>',
  `<numFmts><numFmt numFmtId="166" formatCode=";;;"/></numFmts>
    <cellXfs><xf/><xf numFmtId="166"/><xf><protection hidden="1"/></xf></cellXfs>`,
  '<mergeCells><mergeCell ref="F1:G1"/></mergeCells>')
  const book = await readWorkbook(file)
  expect(book.hiddenSheets).toBe(1)
  expect(book.sheets.map(s => s.name)).toEqual(['Costs'])
  const { cell } = book.sheets[0]
  expect(cell(1, 1)).toEqual({ kind: 'text', value: 'Costs' })
  for (const c of [2, 3, 4, 5, 7]) expect(cell(1, c)).toEqual({ kind: 'hidden' })
  expect(cell(1, 6)).toEqual({ kind: 'number', value: '5' })
  for (const r of [2, 3]) {
    expect(cell(r, 1)).toEqual({ kind: 'hidden' })
    expect(cell(r, 6)).toEqual({ kind: 'hidden' })
  }
})

test('ignores stale and missing formula results including array and shared formula ranges', async () => {
  const { sheets: [{ cell }] } = await readWorkbook(workbook(`
    <row r="1"><c r="A1"><v>15.25</v></c><c r="B1"><v>4.75</v></c>
      <c r="C1"><f>SUM(A1:B1)</f><v>999</v></c><c r="D1"><f>A1+B1</f></c></row>
    <row r="2"><c r="A2"><f t="array" ref="A2:B2">A1:B1*2</f><v>9</v></c><c r="B2"><v>99</v></c></row>
    <row r="3"><c r="A3"><f t="shared" ref="A3:B3" si="1">1+2</f><v>3</v></c><c r="B3"><f t="shared" si="1"/></c></row>`))
  expect(cell(1, 1)).toEqual({ kind: 'number', value: '15.25' })
  expect(cell(1, 2)).toEqual({ kind: 'number', value: '4.75' })
  expect(cell(1, 3)).toEqual({ kind: 'formula' })
  expect(cell(1, 4)).toEqual({ kind: 'uncached' })
  expect(cell(2, 2)).toEqual({ kind: 'formula' })
  expect(cell(3, 2)).toEqual({ kind: 'uncached' })
})

test('XLSX rejects partial, oversized, ambiguous and locked input', async () => {
  for (const body of ['<bad>', '<row r="1"><c r="A2"/></row>', '<row r="1"><c r="A1"/><c r="A1"/></row>',
    '<row r="1"><c r="A1" t="s"><v>0</v></c></row>']) {
    await expect(readWorkbook(workbook(body))).rejects.toThrow(/complete workbook/)
  }
  await expect(readWorkbook(workbook('<row r="10001"><c r="A10001"/></row>'))).rejects.toThrow(/smaller/)
  await expect(readWorkbook(workbook('<row r="10000"><c r="K10000"/></row>'))).rejects.toThrow(/100,000/)
  const compound = new Uint8Array([208, 207, 17, 224, 161, 177, 26, 225])
  await expect(readWorkbook(new File([compound], 'locked.xlsx'))).rejects.toThrow(/unlocked/)
})
