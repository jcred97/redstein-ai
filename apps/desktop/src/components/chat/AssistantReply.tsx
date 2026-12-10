import { memo } from 'react'
import Markdown from 'react-markdown'

type AssistantReplyProps = {
  text: string
  assistantName: string
  onOpenSource: (href: string) => void
}

export const AssistantReply = memo(function AssistantReply({ text, assistantName, onOpenSource }: AssistantReplyProps) {
  return (
    <article className="assistant-reply" aria-label={`${assistantName}’s reply`}>
      <Markdown skipHtml components={{
        img: ({ alt }) => alt || null,
        a: ({ href, children }) => href && /^https?:\/\//i.test(href)
          ? <a href={href} onClick={event => {
            event.preventDefault()
            onOpenSource(href)
          }}>{children}</a>
          : <>{children}</>
      }}>{text}</Markdown>
    </article>
  )
})
