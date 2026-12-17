import { MarkdownContent } from '../../documents/MarkdownContent'

type AssistantReplyProps = {
  text: string
  assistantName: string
  onOpenSource: (href: string) => void
}

export function AssistantReply({ text, assistantName, onOpenSource }: AssistantReplyProps) {
  return <MarkdownContent text={text} label={`${assistantName}’s reply`} onOpenSource={onOpenSource} />
}
