import { memo, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { MarkdownCodeBlock } from './MarkdownCode'
import './MarkdownContent.css'

type MarkdownContentProps = {
  text: string
  label: string
  onOpenSource: (href: string) => void
}

function MarkdownTable({ children }: { children?: ReactNode }) {
  return (
    <div className="markdown-table" role="region" aria-label="Reply table" tabIndex={0}>
      <table>{children}</table>
    </div>
  )
}

export const MarkdownContent = memo(function MarkdownContent({ text, label, onOpenSource }: MarkdownContentProps) {
  return (
    <article className="markdown-content" aria-label={label}>
      <Markdown skipHtml remarkPlugins={[[remarkGfm, { singleTilde: false }]]} components={{
        table: MarkdownTable,
        pre: MarkdownCodeBlock,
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
