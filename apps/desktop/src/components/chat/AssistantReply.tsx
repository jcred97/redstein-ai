import { memo, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

type AssistantReplyProps = {
  text: string
  status?: string
  assistantName: string
  onOpenSource: (href: string) => void
}

function ReplyTable({ children }: { children?: ReactNode }) {
  return (
    <div className="reply-table" role="region" aria-label="Reply table" tabIndex={0}>
      <table>{children}</table>
    </div>
  )
}

export const AssistantReply = memo(function AssistantReply({ text, status, assistantName, onOpenSource }: AssistantReplyProps) {
  return (
    <article className="assistant-reply" aria-label={`${assistantName}’s reply`}>
      {status ? <p className="thinking">{status}</p> : <Markdown skipHtml remarkPlugins={[[remarkGfm, { singleTilde: false }]]} components={{
        table: ReplyTable,
        img: ({ alt }) => alt || null,
        a: ({ href, children }) => href && /^https?:\/\//i.test(href)
          ? <a href={href} onClick={event => {
            event.preventDefault()
            onOpenSource(href)
          }}>{children}</a>
          : <>{children}</>
      }}>{text}</Markdown>}
    </article>
  )
})
