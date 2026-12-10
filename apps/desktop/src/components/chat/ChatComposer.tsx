import type { Ref } from 'react'
import { IntelligencePicker, ModelPicker, type useChatModel } from './ModelPicker'
import './ChatComposer.css'

type ChatComposerProps = {
  compact?: boolean
  assistantName?: string
  inputRef: Ref<HTMLTextAreaElement>
  question: string
  pending: boolean
  historyBusy: boolean
  error: string
  selection: ReturnType<typeof useChatModel>
  model: string
  effort: string | undefined
  onQuestionChange: (value: string) => void
  onModelChange: (value: string) => void
  onEffortChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  onRetrySave?: () => void
}

export function ChatComposer({
  compact, assistantName = 'Redstein', inputRef, question, pending, historyBusy, error,
  selection, model, effort, onQuestionChange, onModelChange, onEffortChange, onSend, onStop, onRetrySave,
}: ChatComposerProps) {
  const hasDraft = Boolean(question.trim())
  const canSend = hasDraft && !pending && !historyBusy && !onRetrySave && !!model
  const efforts = selection.list?.reasoning_efforts[model] ?? []
  const label = `Message ${assistantName}`

  return (
    <form className={compact ? 'chat-composer compact' : 'chat-composer'} onSubmit={event => {
      event.preventDefault()
      if (canSend) onSend()
    }}>
      <textarea
        aria-label={label}
        placeholder={`${label}…`}
        ref={inputRef}
        readOnly={pending || historyBusy}
        rows={1}
        value={question}
        onKeyDown={event => {
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
          event.preventDefault()
          if (!event.repeat && canSend) event.currentTarget.form?.requestSubmit()
        }}
        onChange={event => onQuestionChange(event.target.value)}
      />
      {error && <small role="alert">{error}</small>}
      {hasDraft && !model && !selection.loading && (
        <small role="status">{selection.error || 'Select an available model to send your message.'}</small>
      )}
      {onRetrySave && (
        <button type="button" disabled={historyBusy} onClick={onRetrySave}>Retry saving reply</button>
      )}
      <div className="composer-actions">
        <ModelPicker selection={selection} model={model} disabled={pending} onChoose={onModelChange} />
        {model && effort && (
          <IntelligencePicker choices={efforts} effort={effort} disabled={pending} onChoose={onEffortChange} />
        )}
        {pending ? (
          <button type="button" aria-label="Stop response" title="Stop response" disabled={historyBusy} onClick={onStop}>
            <span className="stop-icon" aria-hidden="true" />
          </button>
        ) : (
          <button type="submit" aria-label="Send message" title="Send message" disabled={!canSend}>
            {hasDraft ? '↑' : (
              <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
                <path d="M4 8v4 M8 3v14 M12 6v8 M16 7v6"
                  fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            )}
          </button>
        )}
      </div>
    </form>
  )
}
