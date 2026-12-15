import type { Ref } from 'react'
import { IntelligencePicker, ModelPicker, type useChatModel } from './ModelPicker'
import './ChatComposer.css'

type ChatComposerProps = {
  placeholder?: string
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
  onCancelEdit?: () => void
}

export function ChatComposer({
  placeholder, assistantName = 'Redstein', inputRef, question, pending, historyBusy, error,
  selection, model, effort, onQuestionChange, onModelChange, onEffortChange, onSend, onStop, onRetrySave, onCancelEdit,
}: ChatComposerProps) {
  const hasDraft = Boolean(question.trim())
  const canSend = hasDraft && !pending && !historyBusy && !onRetrySave && !!model
  const efforts = selection.list?.reasoning_efforts[model] ?? []
  const label = `Message ${assistantName}`
  const sendLabel = onCancelEdit ? 'Send in new chat' : 'Send message'

  return (
    <form className="chat-composer" onSubmit={event => {
      event.preventDefault()
      if (canSend) onSend()
    }}>
      {onCancelEdit && (
        <div className="editing-message">
          Editing message · Sends in a new chat
          <button type="button" disabled={historyBusy} onClick={onCancelEdit}>Cancel edit</button>
        </div>
      )}
      <textarea
        aria-label={label}
        placeholder={placeholder ?? `${label}…`}
        ref={inputRef}
        readOnly={pending || historyBusy}
        rows={1}
        value={question}
        onKeyDown={event => {
          if (event.key === 'Escape' && !historyBusy && !event.nativeEvent.isComposing) onCancelEdit?.()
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
          <button type="submit" aria-label={sendLabel} title={sendLabel} disabled={!canSend}>
            <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24">
              <path d="M12 20V4 M5 11l7-7 7 7" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        )}
      </div>
    </form>
  )
}
