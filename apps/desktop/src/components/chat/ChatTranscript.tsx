import type { Ref, UIEventHandler } from 'react'
import { AssistantReply } from './AssistantReply'
import { ModelChangeNotice } from './ModelChangeNotice'
import './ChatTranscript.css'

export type Exchange = { id: string; question: string; reply: string; model?: string | null }

const statusLabels = {
  thinking: 'Thinking…',
  compacting: 'Compacting conversation…',
  searching: 'Searching the web…',
}
export type ReplyStatus = keyof typeof statusLabels

type ChatTranscriptProps = {
  exchanges: Exchange[]
  pending: string
  replyStatus: ReplyStatus
  ref: Ref<HTMLDivElement>
  onScroll: UIEventHandler<HTMLDivElement>
  onOpenSource: (href: string) => void
  assistantName?: string
}

export function ChatTranscript({
  exchanges, pending, replyStatus, ref, onScroll, onOpenSource, assistantName = 'Redstein',
}: ChatTranscriptProps) {
  let previousModel: string | null | undefined
  return (
    <div hidden={!exchanges.length} className="transcript" role="log" aria-label="Conversation"
      aria-busy={!!pending} ref={ref} onScroll={onScroll}>
      {exchanges.map(exchange => {
        const from = previousModel
        const hasReply = !!exchange.reply.trim()
        if (hasReply) previousModel = exchange.model
        const showChange = hasReply || pending === exchange.id
        return (
          <div key={exchange.id}>
            {showChange && from && exchange.model && from !== exchange.model &&
              <ModelChangeNotice from={from} to={exchange.model} />}
            <article className="user-message" aria-label="Your message">{exchange.question}</article>
            {pending === exchange.id && !exchange.reply
              ? <p className="thinking">{statusLabels[replyStatus]}</p>
              : exchange.reply && <AssistantReply text={exchange.reply} assistantName={assistantName} onOpenSource={onOpenSource} />}
          </div>
        )
      })}
    </div>
  )
}
