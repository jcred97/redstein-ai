import type { Nodes } from 'mdast'
import { markdown } from './markdownBlocks'

const separator = '\n\n'

type Reference = Extract<Nodes, { identifier: string }>

function references(source: string) {
  const result: Reference[] = []
  function visit(node: Nodes) {
    if ('identifier' in node) result.push(node)
    if ('children' in node) node.children.forEach(visit)
  }
  visit(markdown.parse(source))
  return result
}

function referenceKey(node: Reference) {
  const note = node.type === 'footnoteDefinition' || node.type === 'footnoteReference'
  return (note ? 'note:' : 'link:') + node.identifier
}

function sharedLabels(source: string, sections: string[]) {
  const seen = new Map<string, number>()
  const shared = new Set<string>()
  let section = 0
  let end = sections[0].length
  for (const node of references(source)) {
    while (node.position!.start.offset! >= end) {
      section++
      end += separator.length + sections[section].length
    }
    const key = referenceKey(node)
    if (seen.has(key) && seen.get(key) !== section) shared.add(key)
    seen.set(key, section)
  }
  return shared
}

function labelEdit(source: string, node: Reference, name: string) {
  const start = node.position!.start.offset!
  const end = node.position!.end.offset!
  if (node.type === 'linkReference' || node.type === 'imageReference') {
    const from = node.referenceType === 'shortcut' ? end : source.lastIndexOf('][', end - 2) + 1
    return { start: from, end, text: '[' + name + ']' }
  }
  const label = /^\[(?:\\.|[^\]\\])+\]/s.exec(source.slice(start, end))![0]
  const marker = node.type === 'definition' ? '[' : '[^'
  return { start, end: start + label.length, text: marker + name + ']' }
}

function renameLabels(section: string, shared: Set<string>, nextName: () => string) {
  if (!section.includes(']:')) return section
  const names = new Map<string, string>()
  const edits = []
  for (const node of references(section)) {
    const key = referenceKey(node)
    if (!shared.has(key)) continue
    if (!names.has(key)) names.set(key, nextName())
    edits.push(labelEdit(section, node, names.get(key)!))
  }

  let result = ''
  let cursor = 0
  for (const edit of edits.sort((a, b) => a.start - b.start)) {
    result += section.slice(cursor, edit.start) + edit.text
    cursor = edit.end
  }
  return result + section.slice(cursor)
}

function closeOpenFence(section: string) {
  if (!section.includes('```') && !section.includes('~~~')) return section
  const last = markdown.parse(section + separator + '## Next').children.at(-1)
  if (last?.type !== 'code') return section
  const fence = section.slice(last.position!.start.offset!).match(/^`{3,}|^~{3,}/)?.[0]
  return fence ? section + '\n' + fence : section
}

function joinSections(sections: string[]) {
  sections = sections.map((section, i) => i === sections.length - 1 ? section : closeOpenFence(section))
  let source = sections.join(separator)
  if (!source.includes(']:') || sections.filter(section => section.includes('[')).length < 2) return source

  // The combined document exposes conflicts. Parsing each section alone keeps unresolved references literal.
  let shared = sharedLabels(source, sections)
  if (!shared.size) return source
  const reserved = new Set(source.toLowerCase().match(/ref-\d+/g))
  let next = 1
  function nextName() {
    while (reserved.has('ref-' + next)) next++
    return 'ref-' + next++
  }

  // Renaming one label can expose a different pairing in adjacent brackets such as [a][b][c].
  while (shared.size) {
    sections = sections.map(section => renameLabels(section, shared, nextName))
    const updated = sections.join(separator)
    if (updated === source) break
    source = updated
    shared = sharedLabels(source, sections)
  }
  return source
}

export function exportMarkdown(sections: string[]) {
  return new Blob([joinSections(sections) + '\n'], { type: 'text/markdown;charset=utf-8' })
}
