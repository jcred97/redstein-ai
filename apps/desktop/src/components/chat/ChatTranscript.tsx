import type { Ref, UIEventHandler } from 'react'
import type { Exchange } from '../../hooks/useChatSession'
import { ReplyActivity } from './ReplyActivity'
import { AssistantReply } from './AssistantReply'
import { ModelChangeNotice } from './ModelChangeNotice'
import './ChatTranscript.css'

type ChatTranscriptProps = {
  exchanges: Exchange[]
  pending: string
  ref: Ref<HTMLDivElement>
  onScroll: UIEventHandler<HTMLDivElement>
  onOpenSource: (href: string) => void
  assistantName?: string
}

export function ChatTranscript({
  exchanges, pending, ref, onScroll, onOpenSource, assistantName = 'Redstein',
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
            {exchange.activity && <ReplyActivity events={exchange.activity} />}
            {hasReply && (
              <AssistantReply text={exchange.reply} assistantName={assistantName} onOpenSource={onOpenSource} />
            )}
          </div>
        )
      })}
    </div>
  )
}
