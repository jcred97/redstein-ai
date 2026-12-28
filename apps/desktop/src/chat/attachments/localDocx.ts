import { CompoundOfficeFile, OfficeLimit, readOfficeParts, xml } from '../../shared/officeArchive'

const wordNamespaces = [
  'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  'http://purl.oclc.org/ooxml/wordprocessingml/main',
]
const containers = new Set([
  'body', 'p', 'r', 'tbl', 'tr', 'tc', 'hyperlink', 'sdt', 'sdtContent',
  'smartTag', 'customXml', 'ins', 'moveTo', 'fldSimple',
])
const hiddenProperties = new Set(['vanish', 'webHidden', 'specVanish', 'hidden'])
const incomplete = 'Some DOCX body content cannot be read. Paste the relevant text or choose a simpler copy.'
const tooLarge = 'This DOCX is too large. Choose a smaller copy or paste the relevant text.'
class DocxIssue extends Error {}

function hidesText(properties: Element) {
  for (const child of properties.children) {
    if (child.namespaceURI !== properties.namespaceURI) continue
    if (properties.localName === 'trPr' && child.localName === 'del') return true
    if (properties.localName === 'tcPr' && child.localName === 'cellDel') return true
    if (!hiddenProperties.has(child.localName)) continue
    const value = child.getAttributeNS(properties.namespaceURI, 'val')
    if (!value || !['0', 'false', 'off'].includes(value)) return true
  }
  return false
}

function bodyText(node: Element, namespace: string, depth = 0): string {
  const tag = node.localName
  if (depth > 64 || ['altChunk', 'subDoc', 'object', 'oMath', 'oMathPara', 'sym'].includes(tag)) {
    throw new DocxIssue(incomplete)
  }
  if (node.namespaceURI === namespace) {
    if (tag === 'del' || tag === 'moveFrom') return ''
    if (tag === 't') {
      if (node.childElementCount || node.parentElement?.localName !== 'r') throw new DocxIssue(incomplete)
      return node.textContent ?? ''
    }
    if (tag === 'tab') return '\t'
    if (tag === 'br' || tag === 'cr') return '\n'
    if (tag === 'noBreakHyphen') return '‑'
  }
  if (node.namespaceURI !== namespace || !containers.has(tag)) {
    if (node.getElementsByTagNameNS(namespace, 't').length) throw new DocxIssue(incomplete)
    return ''
  }

  let text = ''
  for (const child of node.children) {
    if (child.namespaceURI === namespace && ['rPr', 'trPr', 'tcPr'].includes(child.localName)
        && hidesText(child)) return ''
    text += bodyText(child, namespace, depth + 1)
  }
  if (tag === 'p') return text + '\n'
  if (tag === 'tc') return text.replace(/\n$/, '') + '\t'
  if (tag === 'tr') return text.replace(/\t$/, '') + '\n'
  return text
}

export async function readLocalDocx(file: File, signal?: AbortSignal) {
  try {
    const files = await readOfficeParts(file, name => name === 'word/document.xml' || name === 'word/styles.xml', signal)
    const root = xml(files, 'word/document.xml', 'document').documentElement
    const namespace = root.namespaceURI
    if (!namespace || !wordNamespaces.includes(namespace)) throw new Error()
    const bodies = root.getElementsByTagNameNS(namespace, 'body')
    if (bodies.length !== 1 || bodies[0].parentElement !== root) throw new Error()
    if (files['word/styles.xml']) {
      const styles = xml(files, 'word/styles.xml', 'styles')
      for (const properties of styles.getElementsByTagNameNS(namespace, 'rPr')) {
        if (hidesText(properties)) throw new DocxIssue('This DOCX uses hidden text styles. Paste the visible text instead.')
      }
    }
    const text = bodyText(bodies[0], namespace).replace(/\n$/, '')
    if (!text.trim()) throw new DocxIssue('No readable DOCX body text. For images or scans, paste the text instead.')
    const labelled = '[DOCX body]\n' + text
    let characters = 0
    for (const _ of labelled) {
      if (++characters > 100_000) throw new DocxIssue('DOCX text exceeds 100,000 characters. Choose a shorter excerpt.')
    }
    return labelled
  } catch (error) {
    signal?.throwIfAborted()
    if (error instanceof DocxIssue) throw error
    if (error instanceof CompoundOfficeFile) {
      throw new Error('This may be a password-protected or older Word file. Save an unlocked DOCX copy.')
    }
    if (error instanceof OfficeLimit) throw new Error(tooLarge)
    throw new Error('Could not read this DOCX. Choose a valid, unlocked Word document or paste the text.')
  }
}
