import type { Unzipped } from 'fflate'
import { xml } from '../../../shared/officeArchive'
import { literal, textCell } from './sheetValues'
import type { Cell } from './types'

export function elements(parent: Element | Document, tag: string) {
  return Array.from(parent.getElementsByTagNameNS('*', tag))
}

export function enabled(element: Element, name: string) {
  const value = element.getAttribute(name)
  if (value === null || value === '0' || value === 'false') return false
  if (value === '1' || value === 'true') return true
  throw new Error()
}

function cellStyles(files: Unzipped) {
  const styles = xml(files, 'xl/styles.xml', 'styleSheet')
  const formats = new Map<string, string>()
  for (const format of elements(styles, 'numFmt')) {
    const id = format.getAttribute('numFmtId')
    const code = format.getAttribute('formatCode')
    if (id && code && format.parentElement?.localName === 'numFmts') formats.set(id, code)
  }
  const defaults = elements(styles, 'cellStyleXfs')[0]?.children
  return Array.from(elements(styles, 'cellXfs')[0]?.children ?? [], style => {
    const base = defaults?.[Number(style.getAttribute('xfId') ?? 0)]
    if ([base, style].some(xf => xf && elements(xf, 'protection').some(p => enabled(p, 'hidden')))) return 'hidden'
    const inherited = base?.getAttribute('numFmtId') ?? '0'
    const id = style.getAttribute('numFmtId') ?? inherited
    if (id !== inherited && style.hasAttribute('applyNumberFormat') && !enabled(style, 'applyNumberFormat')) {
      return 'unsupported'
    }
    const custom = formats.get(id)
    if (custom) {
      if (/^;\s*;\s*;\s*$/.test(custom)) return 'hidden'
      return /^(general|(?:#,##)?0(?:\.[0#]+)?)$/i.test(custom) ? 'plain' : 'unsupported'
    }
    if (id === '49') return 'text'
    return /^[0-4]$/.test(id) ? 'plain' : 'unsupported'
  })
}

function stringValue(node: Element) {
  return elements(node, 't')
    .filter(part => part.parentElement === node || part.parentElement?.localName === 'r')
    .map(part => part.textContent).join('')
}

export function cellReader(files: Unzipped) {
  const styles = files['xl/styles.xml'] ? cellStyles(files) : []
  const strings = files['xl/sharedStrings.xml']
    ? elements(xml(files, 'xl/sharedStrings.xml', 'sst'), 'si').map(stringValue) : []

  return (cell: Element, defaultStyle: string): Cell => {
    const id = cell.getAttribute('s') ?? defaultStyle
    const style = styles[Number(id)] ?? (id === '0' ? 'plain' : 'unsupported')
    if (style === 'hidden') return { kind: 'hidden' }
    const data = elements(cell, 'v')
    if (data.length > 1) throw new Error()
    const raw = data[0]?.textContent ?? ''
    if (elements(cell, 'f').length) return { kind: raw.trim() ? 'formula' : 'uncached' }
    if (style === 'unsupported') return { kind: 'unsupported' }
    const type = cell.getAttribute('t') ?? 'n'
    if (type === 's' || type === 'inlineStr') {
      const value = type === 's' ? strings[Number(raw)] : stringValue(elements(cell, 'is')[0])
      if ((type === 's' && !/^\d+$/.test(raw)) || value === undefined) throw new Error()
      return textCell(value)
    }
    if (type === 'b' && (raw === '0' || raw === '1')) return { kind: 'text', value: raw === '1' ? 'TRUE' : 'FALSE' }
    if (type !== 'n' || style === 'text') return { kind: 'unsupported' }
    return literal(raw)
  }
}
