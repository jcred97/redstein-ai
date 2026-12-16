import type { Nodes } from 'mdast'
import remarkGfm from 'remark-gfm'
import remarkParse from 'remark-parse'
import { unified } from 'unified'
import type { Exchange } from '../../hooks/useChatSession'
import type { ChatSummary } from '../../screens/ChatHistory'
import { formatChatTime } from './chatTime'
import type { ExportBlock, ExportDocument } from './exportTypes'

export type ExportFormat = 'docx' | 'pdf' | 'md'
type Target = { chat: ChatSummary } | { reply: Exchange }
type Message = { author: string; time?: string; body: string }

const markdown = unified().use(remarkParse).use(remarkGfm, { singleTilde: false })

function plainText(node: Nodes): string {
  if ('value' in node) return node.value
  if (node.type === 'break') return '\n'
  if (node.type === 'image' || node.type === 'imageReference') return node.alt ?? ''
  if (!('children' in node)) return ''
  if (node.type === 'list') {
    return node.children.map((item, index) => {
      const marker = node.ordered ? ((node.start ?? 1) + index) + '. ' : '• '
      const check = item.checked == null ? '' : item.checked ? '[x] ' : '[ ] '
      return marker + check + plainText(item)
    }).join('\n')
  }
  const multiline = node.type === 'listItem' || node.type === 'blockquote'
  const text = node.children.map(plainText).join(multiline ? '\n' : '')
  if (node.type === 'link' && /^https?:\/\//i.test(node.url) && text !== node.url) {
    return text + ' (' + node.url + ')'
  }
  return text
}

export function replyBlocks(body: string): ExportBlock[] {
  return markdown.parse(body).children.map((node): ExportBlock => {
    switch (node.type) {
      case 'table': {
        const width = node.children[0].children.length
        const rows = node.children.map(row =>
          Array.from({ length: width }, (_, i) => row.children[i] ? plainText(row.children[i]) : '')
        )
        return { kind: 'table', rows }
      }
      case 'heading': return { kind: 'heading', text: plainText(node) }
      case 'code': return { kind: 'code', text: node.value }
      case 'blockquote': return { kind: 'quote', text: plainText(node) }
      case 'thematicBreak': return { kind: 'paragraph', text: '———' }
      case 'definition': return { kind: 'paragraph', text: node.identifier + ': ' + node.url }
      default: return { kind: 'paragraph', text: plainText(node) }
    }
  })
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
