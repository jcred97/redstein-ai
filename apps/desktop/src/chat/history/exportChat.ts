import type { ChatSummary, Exchange } from '../../bridge/chat'
import { formatChatTime } from '../transcript/chatTime'
import { exportMarkdown } from '../../documents/exportMarkdown'
import { markdownBlocks } from '../../documents/markdownBlocks'
import type { ExportDocument } from '../../documents/exportTypes'

export type ExportFormat = 'docx' | 'pdf' | 'md'
type Target = ({ chat: ChatSummary } | { reply: Exchange }) & { workspace?: 'coding' }
type Message = { author: string; time?: string; body: string }

async function transcript(target: Target) {
  const messages: Message[] = []
  const title = 'chat' in target ? target.chat.title : 'Redstein reply'
  const result = 'chat' in target
    ? await window.desktopChats.load(target.chat.id, target.workspace)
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
    return exportMarkdown(['# ' + title, ...sections])
  }
  const document: ExportDocument = {
    title,
    sections: messages.map(({ author, time, body }) => ({
      heading: author, detail: time,
      blocks: author === 'You' ? [{ kind: 'paragraph', text: body }] : markdownBlocks(body),
    })),
  }
  if (format === 'pdf') return (await import('../../documents/exportPdf')).exportPdf(document)
  return (await import('../../documents/exportWord')).exportWord(document)
}

function filename(title: string, format: ExportFormat) {
  const safe = title.replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '-').trim()
  const stem = Array.from(safe).slice(0, 80).join('').replace(/[. ]+$/, '') || 'Chat'
  return 'Redstein - ' + stem + '.' + format
}

export async function exportChat(target: Target, format: ExportFormat, signal?: AbortSignal) {
  const { title, messages } = await transcript(target)
  signal?.throwIfAborted()
  const blob = await generate(title, messages, format)
  signal?.throwIfAborted()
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
