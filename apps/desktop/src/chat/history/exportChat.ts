import type { ChatSummary, Exchange } from '../../bridge/chat'
import { formatChatTime } from '../transcript/chatTime'
import { downloadDocument, type DocumentSource, type ExportFormat } from '../../documents/downloadDocument'

type Target = ({ chat: ChatSummary } | { reply: Exchange }) & { workspace?: 'coding' }

export async function exportChat(target: Target, format: ExportFormat, signal?: AbortSignal) {
  const sections: DocumentSource['sections'] = []
  const title = 'chat' in target ? target.chat.title : 'Redstein reply'
  const result = 'chat' in target
    ? await window.desktopChats.load(target.chat.id, target.workspace)
    : { exchanges: [target.reply] }
  if ('error' in result) throw new Error(result.error)
  for (const turn of result.exchanges) {
    if ('chat' in target) {
      const files = turn.attachments?.map(file => file.name).join(', ')
      const body = [turn.question, files && 'Attachments: ' + files].filter(Boolean).join('\n\n')
      if (body) sections.push({ heading: 'You', plain: true, detail: formatChatTime(turn.questionAt), body })
    }
    if (turn.reply.trim()) {
      sections.push({ heading: 'Redstein', detail: formatChatTime(turn.replyAt), body: turn.reply })
    }
  }
  if (!sections.length) throw new Error('There are no saved messages to export.')
  await downloadDocument({ title, sections }, format, signal)
}
