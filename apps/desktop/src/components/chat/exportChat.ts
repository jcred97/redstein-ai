import type { Blockquote, FootnoteDefinition, Nodes, Table } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { Exchange } from '../../hooks/useChatSession'
import type { ChatSummary } from '../../screens/ChatHistory'
import { formatChatTime } from './chatTime'
import type { ExportBlock, ExportDocument, ExportRun, ExportText } from './exportTypes'

export type ExportFormat = 'docx' | 'pdf' | 'md'
type Target = { chat: ChatSummary } | { reply: Exchange }
type Message = { author: string; time?: string; body: string }

const markdown = unified().use(remarkParse).use(remarkGfm, { singleTilde: false })

function inlineText(node: Nodes, noteNumber: (id: string) => number, prefix = ''): ExportText {
  const runs: ExportRun[] = []

  function append(text: string, strike = false) {
    if (!text) return
    const last = runs.at(-1)
    if (last && !!last.strike === strike) last.text += text
    else runs.push(strike ? { text, strike } : { text })
  }

  function visit(part: Nodes, strike = false): void {
    if ('value' in part) return append(part.value, strike)
    if (part.type === 'break') return append('\n', strike)
    if (part.type === 'image' || part.type === 'imageReference') return append(part.alt ?? '', strike)
    if (part.type === 'footnoteReference') return append('[' + noteNumber(part.identifier) + ']', strike)
    if (!('children' in part)) return
    if (part.type === 'list') {
      part.children.forEach((item, index) => {
        const marker = part.ordered ? ((part.start ?? 1) + index) + '. ' : '• '
        const check = item.checked == null ? '' : item.checked ? '[x] ' : '[ ] '
        append((index ? '\n' : '') + marker + check, strike)
        visit(item, strike)
      })
      return
    }

    const multiline = part.type === 'listItem' || part.type === 'blockquote' ||
      part.type === 'footnoteDefinition' || part.type === 'table'
    part.children.forEach((child, index) => {
      if (index && multiline) append('\n', strike)
      if (index && part.type === 'tableRow') append(' | ', strike)
      visit(child, strike || part.type === 'delete')
    })
    if (part.type === 'link' && /^https?:\/\//i.test(part.url)) {
      const [first] = part.children
      if (part.children.length !== 1 || first.type !== 'text' || first.value !== part.url) {
        append(' (' + part.url + ')', strike)
      }
    }
  }

  append(prefix)
  visit(node)
  return runs.some(run => run.strike) ? runs : runs[0]?.text ?? ''
}

export function replyBlocks(body: string): ExportBlock[] {
  const root = markdown.parse(body)
  const definitions: FootnoteDefinition[] = []
  const numbers = new Map<string, number>()

  function noteNumber(id: string) {
    if (!numbers.has(id)) numbers.set(id, numbers.size + 1)
    return numbers.get(id)!
  }

  function collectNotes(node: Nodes) {
    if (!('children' in node)) return
    for (const child of node.children) {
      if (child.type === 'footnoteDefinition') definitions.push(child)
      collectNotes(child)
    }
    node.children = node.children.filter(child => child.type !== 'footnoteDefinition')
  }

  function tableRows(node: Table) {
    const width = node.children[0].children.length
    return node.children.map(row =>
      Array.from({ length: width }, (_, i) => row.children[i] ? inlineText(row.children[i], noteNumber) : '')
    )
  }

  function quoteBlocks(quote: Blockquote): ExportBlock[] {
    const parts: (Blockquote | Table)[] = []
    function collect(node: Blockquote) {
      for (const child of node.children) {
        const last = parts.at(-1)
        if (child.type === 'blockquote') collect(child)
        else if (child.type === 'table') parts.push(child)
        else if (last?.type === 'blockquote') last.children.push(child)
        else parts.push({ type: 'blockquote', children: [child] })
      }
    }
    collect(quote)
    return parts.map(part => part.type === 'table'
      ? { kind: 'table', rows: tableRows(part), quoted: true }
      : { kind: 'quote', text: inlineText(part, noteNumber) })
  }

  collectNotes(root)
  const blocks = root.children.flatMap((node): ExportBlock | ExportBlock[] => {
    switch (node.type) {
      case 'table': return { kind: 'table', rows: tableRows(node) }
      case 'heading': return { kind: 'heading', text: inlineText(node, noteNumber) }
      case 'code': return { kind: 'code', text: node.value }
      case 'blockquote': return quoteBlocks(node)
      case 'thematicBreak': return { kind: 'paragraph', text: '———' }
      case 'definition': return { kind: 'paragraph', text: node.identifier + ': ' + node.url }
      default: return { kind: 'paragraph', text: inlineText(node, noteNumber) }
    }
  })

  if (definitions.length) {
    blocks.push({ kind: 'heading', text: 'Notes' })
    for (const note of definitions) noteNumber(note.identifier)
    definitions.sort((a, b) => noteNumber(a.identifier) - noteNumber(b.identifier))
    for (const note of definitions) {
      const prefix = '[' + noteNumber(note.identifier) + '] '
      blocks.push({ kind: 'paragraph', text: inlineText(note, noteNumber, prefix) })
    }
  }
  return blocks
}

async function transcript(target: Target) {
  const messages: Message[] = []
  const title = 'chat' in target ? target.chat.title : 'Redstein reply'
  const result = 'chat' in target
    ? await window.desktopChats.load(target.chat.id)
    : { exchanges: [target.reply] }
  if ('error' in result) throw new Error(result.error)
  for (const turn of result.exchanges) {
    if ('chat' in target) {
      const files = turn.attachments?.map(file => file.name).join(', ')
      const body = [turn.question, files && 'Attachments: ' + files].filter(Boolean).join('\n\n')
      if (body) messages.push({ author: 'You', time: formatChatTime(turn.questionAt), body })
    }
    if (turn.reply.trim()) {
      messages.push({ author: 'Redstein', time: formatChatTime(turn.replyAt), body: turn.reply })
    }
  }
  if (!messages.length) throw new Error('There are no saved messages to export.')
  return { title, messages }
}

async function generate(title: string, messages: Message[], format: ExportFormat) {
  if (format === 'md') {
    const sections = messages.map(({ author, time, body }) =>
      '## ' + author + (time ? ' · ' + time : '') + '\n\n' + body
    )
    return new Blob(['# ' + title + '\n\n' + sections.join('\n\n') + '\n'], { type: 'text/markdown;charset=utf-8' })
  }
  const document: ExportDocument = {
    title,
    messages: messages.map(({ author, time, body }) => ({
      author, time, blocks: author === 'You' ? [{ kind: 'paragraph', text: body }] : replyBlocks(body),
    })),
  }
  if (format === 'pdf') return (await import('./exportPdf')).exportPdf(document)
  return (await import('./exportWord')).exportWord(document)
}

function filename(title: string, format: ExportFormat) {
  const safe = title.replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '-').trim()
  const stem = Array.from(safe).slice(0, 80).join('').replace(/[. ]+$/, '') || 'Chat'
  return 'Redstein - ' + stem + '.' + format
}

export async function exportChat(target: Target, format: ExportFormat) {
  const { title, messages } = await transcript(target)
  const blob = await generate(title, messages, format)
  const link = document.createElement('a')
  link.download = filename(title, format)
  link.href = URL.createObjectURL(blob)
  document.body.appendChild(link)
  try {
    link.click()
  } finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  }
}
