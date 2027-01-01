import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { ReplyStatistics } from '../../bridge/chat'
import { pixelArt } from '../../shared/pixelArt'
import { formatChatTime } from './chatTime'
import { formatReplyStatistics } from './replyStatistics'
import './MessageActions.css'

type MessageActionsProps = {
  text: string
  kind: 'question' | 'reply'
  timestamp?: string
  statistics?: ReplyStatistics
  hasFiles?: boolean
  getImage?: () => Promise<Blob>
  onEdit?: () => void
  onCanvas?: () => void
  onExport?: () => void
  onRetry?: () => void
  onRegenerate?: () => void
}

type ActionProps = { label: string; title?: string; onClick: () => void; children: ReactNode; showLabel?: boolean }

function Action({ label, title = label, onClick, children, showLabel }: ActionProps) {
  return (
    <button type="button" aria-label={label} title={title} onClick={onClick}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none"
        stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        {children}
      </svg>
      {showLabel && label}
    </button>
  )
}

export function MessageActions({ text, kind, timestamp, statistics, hasFiles, getImage, onEdit, onCanvas, onExport, onRetry, onRegenerate }: MessageActionsProps) {
  const time = formatChatTime(timestamp)
  const summary = statistics && formatReplyStatistics(statistics)
  const canOpenCanvas = !!onCanvas
  const generated = !!getImage
  const image = useMemo(() => canOpenCanvas && (generated || !!pixelArt(text)), [canOpenCanvas, generated, text])
  const [feedback, setFeedback] = useState('')
  useEffect(() => {
    if (!feedback) return
    const timer = window.setTimeout(() => setFeedback(''), 2500)
    return () => window.clearTimeout(timer)
  }, [feedback])

  async function copy() {
    try {
      if (getImage) {
        const png = await getImage()
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
      } else await navigator.clipboard.writeText(text)
      setFeedback('Copied')
    } catch {
      setFeedback('Could not copy')
    }
  }

  return (
    <div className={`message-actions ${kind}-actions`} role="group" data-visible={kind === 'reply' || onRetry || feedback ? true : undefined}
      aria-label={kind === 'question' ? 'Message actions' : 'Reply actions'}>
      {(text || getImage) && <Action label={kind === 'question' ? 'Copy message' : generated ? 'Copy original image' : 'Copy reply'} onClick={copy}>
        <rect x="7" y="7" width="10" height="11" rx="2" />
        <path d="M12.5 4V3.5A1.5 1.5 0 0 0 11 2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2" />
      </Action>}
      {onEdit && <Action label="Edit message" onClick={onEdit}>
        <path d="m3 13 10-10a2.83 2.83 0 0 1 4 4L7 17l-5 1 1-5Zm9-9 4 4" />
      </Action>}
      {onCanvas && image && <Action label="Open image in Canvas" onClick={onCanvas} showLabel>
        <rect x="2" y="3" width="16" height="14" rx="2" />
        <circle cx="7" cy="8" r="1.5" />
        <path d="m3 16 4-4 2 2 5-5 4 4" />
      </Action>}
      {onCanvas && !image && <Action label="Open reply in canvas" onClick={onCanvas}>
        <path d="M9 3H3v14h14v-6M10 10l7-7M11 3h6v6" />
      </Action>}
      {onExport && <Action label="Export reply" onClick={onExport}>
        <path d="M10 2v10m-4-4 4 4 4-4M3 12v5h14v-5" />
      </Action>}
      {onRetry && <Action label="Retry" onClick={onRetry} showLabel
        title={hasFiles ? 'Retry and resend files to OpenAI' : 'Retry'}>
        <path d="M3 3v5h5M3 8a7.2 7.2 0 1 1 1 6" />
      </Action>}
      {onRegenerate && <Action label="Regenerate reply" onClick={onRegenerate}
        title={hasFiles ? 'Regenerate in a new chat and resend files to OpenAI' : 'Regenerate reply in a new chat'}>
        <path d="M17 3v5h-5M3 17v-5h5M3 8a7.3 7.3 0 0 1 14-1M17 12a7.3 7.3 0 0 1-14 1" />
      </Action>}
      <span role="status">{feedback}</span>
      {time && <time dateTime={timestamp}>{time}</time>}
      {summary && <span className="reply-statistics" role="group" aria-label="Reply statistics">{summary}</span>}
    </div>
  )
}
