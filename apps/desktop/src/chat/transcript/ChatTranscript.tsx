import { readReplyImage, useReplyImage } from '../../shared/hooks/useReplyImage'
import { AttachmentList } from '../attachments/Attachments'
import { isLlama, isOllama, isUncensored } from '../models/localConnections'
import { useEffect, useRef, useState, type RefObject, type UIEventHandler } from 'react'
import { ConversationNavigator } from './ConversationNavigator'
import type { Exchange } from '../../bridge/chat'
import { ReplyActivity } from './ReplyActivity'
import { AssistantReply } from './AssistantReply'
import { ModelChangeNotice, useLocalModelLabels } from './ModelChangeNotice'
import { modelName } from '../../shared/modelName'
import { ollamaModelName } from '../models/ollamaModelLabels'
import { MessageActions } from './MessageActions'
import './ChatTranscript.css'

type ChatTranscriptProps = {
  local?: boolean
  llamaChat?: boolean
  chatId: string
  onImageLoad?: () => void
  exchanges: Exchange[]
  pending?: string
  loadingQuestion?: string
  ref?: RefObject<HTMLDivElement | null>
  onScroll?: UIEventHandler<HTMLDivElement>
  onOpenSource: (href: string) => void
  onEdit?: (exchange: Exchange) => void
  onCanvas?: (exchange: Exchange) => void
  onExport?: (exchange: Exchange) => void
  onRetry?: (exchange: Exchange) => void
  onRegenerate?: (exchange: Exchange) => void
  assistantName?: string
}

type ReplyImageProps = {
  chatId: string
  turnId: string
  transcript: RefObject<HTMLDivElement | null>
  open?: () => void
}

function ReplyImage({ chatId, turnId, transcript, open }: ReplyImageProps) {
  const placeholder = useRef<HTMLDivElement>(null)
  const [requested, setRequested] = useState(typeof IntersectionObserver === 'undefined')
  const { url, error } = useReplyImage(chatId, requested ? turnId : undefined)

  useEffect(() => {
    if (requested || !placeholder.current || !transcript.current) return
    // The transcript clips its contents, so the preload margin must start at its edges.
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setRequested(true)
    }, { root: transcript.current, rootMargin: '400px 0px' })
    observer.observe(placeholder.current)
    return () => observer.disconnect()
  }, [requested, transcript])

  if (!url) return (
    <div ref={placeholder} className="reply-image-placeholder">
      {requested && <span role="status">{error || 'Loading image...'}</span>}
    </div>
  )
  return (
    <button type="button" className="reply-image" aria-label="View generated image" disabled={!open} onClick={open}>
      <img src={url} alt="Generated image preview" />
    </button>
  )
}

function LoadingTurn({ question }: { question: string }) {
  const [started] = useState(Date.now)
  return (
    <div>
      <div className="message-block">
        <article className="user-message" aria-label="Your message">{question}</article>
      </div>
      <ReplyActivity events={[{ stage: 'loadingModel', at: started }]} />
    </div>
  )
}

export function ChatTranscript({
  chatId, local = false, llamaChat, onImageLoad, onCanvas, onExport, loadingQuestion,
  exchanges, pending, ref, onScroll, onOpenSource, onEdit, onRetry, onRegenerate, assistantName = 'Redstein',
}: ChatTranscriptProps) {
  let previous: Exchange | undefined
  const localLabel = useLocalModelLabels(exchanges)
  const localRef = useRef<HTMLDivElement>(null)
  const transcript = ref ?? localRef
  const log = (
    <div hidden={!exchanges.length && !loadingQuestion} className="transcript" role="log" aria-label="Conversation"
      aria-busy={!!pending || !!loadingQuestion} ref={transcript} onScroll={onScroll} onLoadCapture={onImageLoad}>
      {exchanges.map(exchange => {
        const continued = llamaChat && isOllama(previous?.connection) && isLlama(exchange.connection)
        const from = previous?.model
        const to = exchange.model
        const localChange = previous && isLlama(previous.connection) && isLlama(exchange.connection) &&
          (from !== to || previous.connection !== exchange.connection) ? previous : undefined
        const fromLocal = previous?.connection?.startsWith('ollama') ?? local
        const toLocal = exchange.connection?.startsWith('ollama') ?? local
        const apiTurn = !exchange.connection || exchange.connection === 'openai-api'
        const hasReply = !!exchange.reply.trim()
        const files = exchange.localFiles ?? exchange.attachments
        const filesOnly = exchange.attachmentOnly && (files?.length || exchange.localSheets?.length)
        const stopped = exchange.activity?.at(-1)?.stage === 'stopped'
        if (hasReply) previous = exchange
        const showChange = hasReply || pending === exchange.id
        return (
          <div key={exchange.id} data-turn-id={exchange.id}>
            {isOllama(exchange.connection) ? (
              <div className="model-change">{llamaChat ? 'Copied from Ollama' : 'Ollama'} · {exchange.model} · {isUncensored(exchange.connection) ? 'Uncensored' : 'Standard'}</div>
            ) : continued ? (
              <div className="model-change">Continued in llama.cpp</div>
            ) : showChange && localChange ? (
              <ModelChangeNotice from={localLabel(localChange)} to={localLabel(exchange)} />
            ) : showChange && from && to && from !== to &&
              <ModelChangeNotice from={fromLocal ? ollamaModelName(from) : modelName(from)}
                to={toLocal ? ollamaModelName(to) : modelName(to)} />}
            <div className="message-block">
              {files && <AttachmentList chatId={chatId} turnId={exchange.id} files={files} />}
              {exchange.localSheets?.map(({ name, sheet, range, total }, index) => (
                <div className="local-sheet-summary" key={index}>
                  <span><bdi>{name}</bdi> · <bdi>{sheet}</bdi>!{range}</span>
                  <strong>{total === undefined ? 'No local total' : 'Local total ' + total}</strong>
                </div>
              ))}
              {!filesOnly && <article className="user-message" aria-label="Your message">{exchange.question}</article>}
              <MessageActions kind="question" text={filesOnly ? '' : exchange.question} timestamp={exchange.questionAt}
                hasFiles={!!exchange.attachments?.length}
                onEdit={apiTurn && !exchange.replyImage && onEdit ? () => onEdit(exchange) : undefined}
                onRetry={apiTurn && (!hasReply || stopped) && exchange === exchanges.at(-1) && onRetry ? () => onRetry(exchange) : undefined} />
            </div>
            {exchange.activity && <ReplyActivity events={exchange.activity} />}
            {pending === exchange.id && exchange.activity?.at(-1)?.stage === 'creatingImage' &&
              <div className="image-progress" aria-hidden="true" />}
            {hasReply && (
              <div className="message-block">
                {exchange.replyImage && (apiTurn || isLlama(exchange.connection))
                  ? <ReplyImage key={chatId} chatId={chatId} turnId={exchange.id} transcript={transcript}
                      open={onCanvas && (() => onCanvas(exchange))} />
                  : <AssistantReply text={exchange.reply} assistantName={assistantName} onOpenSource={onOpenSource} />}
                {pending !== exchange.id && (
                  <MessageActions kind="reply" text={exchange.reply} timestamp={exchange.replyAt}
                    statistics={exchange.statistics}
                    getImage={exchange.replyImage && (apiTurn || isLlama(exchange.connection))
                      ? () => readReplyImage(chatId, exchange.id) : undefined}
                    onCanvas={onCanvas && (() => onCanvas(exchange))}
                    onExport={!exchange.replyImage && onExport ? () => onExport(exchange) : undefined}
                    hasFiles={!!exchange.attachments?.length}
                    onRegenerate={apiTurn && !exchange.replyImage && onRegenerate ? () => onRegenerate(exchange) : undefined} />
                )}
              </div>
            )}
          </div>
        )
      })}
      {loadingQuestion && <LoadingTurn question={loadingQuestion} />}
    </div>
  )
  return (
    <>
      {log}
      {exchanges.length > 0 && (
        <ConversationNavigator key={chatId} chatId={chatId} transcript={transcript} exchanges={exchanges} />
      )}
    </>
  )
}
