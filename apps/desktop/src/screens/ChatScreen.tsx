import './ChatScreen.css'

type ChatScreenProps = {
  question: string
  onQuestionChange: (value: string) => void
}

export function ChatScreen({ question, onQuestionChange }: ChatScreenProps) {
  return (
    <main className="chat-screen" aria-labelledby="chat-title">
      <h1 id="chat-title">Ask Redstein</h1>
      <div className="composer">
        <textarea
          aria-label="Message Redstein"
          aria-describedby="draft-status"
          placeholder="Message Redstein…"
          autoFocus
          rows={3}
          value={question}
          onChange={event => onQuestionChange(event.target.value)}
        />
        <small id="draft-status">Draft only · Chat isn’t connected yet</small>
      </div>
    </main>
  )
}
