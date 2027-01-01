import { useLayoutEffect, useRef, useState, type ComponentProps, type Ref } from 'react'
import type { DraftAttachment, LocalImageDraft } from '../../bridge/attachments'
import { ManageChatGPTUsage } from '../../shared/ui/ManageChatGPTUsage'
import { acceptedFiles, acceptedImages, acceptedLocalFiles, addFiles } from '../attachments/attachmentFiles'
import { DraftFiles } from '../attachments/Attachments'
import { changeImageMode, imageModes } from '../attachments/images/imageModes'
import { localFileNotice } from '../attachments/localFileNotice'
import { useSpreadsheetSelection } from '../attachments/spreadsheets/useSpreadsheetSelection'
import { IntelligencePicker, ModelPicker, type PlanPickerProps } from '../models/ModelPicker'
import { canSendLocal } from '../models/localConnections'
import { SpeedPicker } from '../models/SpeedPicker'
import type { Speed } from '../../bridge/models'
import type { ChatModelSelection } from '../models/useChatModel'
import './ChatComposer.css'

type DraftProps = {
  value: string
  onChange: (value: string) => void
}

export function ComposerInput({ value, onChange, ...props }: DraftProps & Omit<ComponentProps<'textarea'>, keyof DraftProps>) {
  return <textarea {...props} rows={1} value={value} onChange={event => onChange(event.target.value)} />
}

export function AttachButton(props: ComponentProps<'button'>) {
  return (
    <button type="button" aria-label="Attach files" {...props}>
      <svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
        <path d="M3 11h16M11 3v16" />
      </svg>
    </button>
  )
}

export function SendButton({ label = 'Send message', title = label, disabled }: {
  label?: string
  title?: string
  disabled: boolean
}) {
  return (
    <button type="submit" aria-label={label} title={title} disabled={disabled}>
      <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24">
        <path d="M12 20V4 M5 11l7-7 7 7" fill="none" stroke="currentColor"
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </button>
  )
}

type ChatComposerProps = PlanPickerProps & {
  checkingConnection?: boolean
  planNotice?: string
  planTurn?: boolean
  planRecovery?: { label: string; refresh: () => void }
  usageLimit?: boolean
  onBindAccount?: () => void
  imageNotice?: string
  apiImage?: boolean
  canvasCommand?: boolean
  canvasDisabled: boolean
  attachments: DraftAttachment[]
  onAttachmentsChange: (files: DraftAttachment[]) => void
  allowLocalFiles?: boolean
  fileDestinationMismatch?: boolean
  keepOriginalFiles?: boolean
  placeholder?: string
  assistantName?: string
  inputRef: Ref<HTMLTextAreaElement>
  question: string
  pending: boolean
  allowDraftWhileReplying: boolean
  preparationPhase?: 'idle' | 'checking' | 'loading'
  historyBusy: boolean
  error: string
  selection: ChatModelSelection
  model: string
  effort: string | undefined
  speeds: Speed[]
  speed: Speed
  chooseSpeed: (speed: Speed) => void
  onQuestionChange: (value: string) => void
  onModelChange: (value: string) => void
  onEffortChange: (value: string) => void
  onSend: () => void
  onStop: () => void
  onRetrySave?: () => void
  onCancelEdit?: () => void
}

export function ChatComposer({
  canvasCommand = false, canvasDisabled, imageNotice, apiImage,
  attachments, onAttachmentsChange, keepOriginalFiles, allowLocalFiles = false, fileDestinationMismatch = false,
  placeholder, assistantName = 'Redstein', inputRef, question, pending: responding, historyBusy, error,
  allowDraftWhileReplying, preparationPhase = 'idle',
  selection, model, effort, onQuestionChange, onModelChange, onEffortChange, onSend, onStop, onRetrySave, onCancelEdit,
  speeds, speed, chooseSpeed,
  checkingConnection, planTurn, planRecovery, usageLimit, onBindAccount, planModel, planAccountKey, linkedAccountKey, planNotice, onPlanModelChange, onPlanCatalogChange,
  isChatGPT, planMode, localChoice, localOnly, allowLlama, apiAllowed, onLocalModelChange,
}: ChatComposerProps) {
  const picker = useRef<HTMLInputElement>(null)
  const { selectRange, dialog } = useSpreadsheetSelection()
  const [reading, setReading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [fileError, setFileError] = useState('')
  const editing = !!onCancelEdit
  const plan = !!localChoice || isChatGPT
  const codex = isChatGPT && planMode === 'codex'
  const connectionLabel = localChoice ? 'llama.cpp' : 'ChatGPT'
  const preparing = preparationPhase !== 'idle'
  const pending = responding || preparing
  const stopLabel = preparationPhase === 'loading' ? 'Stop loading model' : 'Stop response'
  const blocked = pending || historyBusy || !!onRetrySave || !!keepOriginalFiles
  const modelLocked = !!planTurn && (blocked || (!onPlanModelChange && !onLocalModelChange))
  const localFiles = allowLocalFiles && !!localChoice
  const directChatGPT = isChatGPT && !codex && !localOnly && !editing
  const chatGPTFiles = directChatGPT && !!planAccountKey && !!planModel
  const hasChatGPTImages = attachments.some(file => 'forChatGPT' in file)
  const { hasImages, needsReview, requireVision, hasPrintedText } = imageModes(attachments)
  const showMode = hasImages && localFiles && !fileDestinationMismatch && !canvasCommand && !imageNotice
  const imageAllowed = hasChatGPTImages ? chatGPTFiles && !fileDestinationMismatch && !canvasCommand && !imageNotice
    : !hasImages || (showMode && !needsReview && (!requireVision || localChoice?.visionSupported === true))
  const imagePlaceholder = (requireVision || hasChatGPTImages) && imageAllowed
    ? attachments.length === 1 ? 'Ask about this image…' : 'Ask about these attachments…'
    : undefined
  const modeLabel = needsReview || !requireVision ? 'Read printed text'
    : hasPrintedText ? 'Understand image + Read printed text' : 'Understand image'
  const attachmentsBlocked = blocked || fileDestinationMismatch || (plan && !localFiles && !chatGPTFiles)
  const hasDraft = Boolean(question.trim() || attachments.length || keepOriginalFiles)
  const textReady = localChoice ? canSendLocal(localChoice) : !!planModel && !!planAccountKey
  const ready = plan ? textReady && (!attachments.length || localFiles || chatGPTFiles) && !editing : !!model
  const canSubmit = hasDraft && !reading && !fileDestinationMismatch && !pending && !historyBusy && !onRetrySave
  const canSend = canSubmit && imageAllowed && !imageNotice && (canvasCommand ? !canvasDisabled : ready)
  const fileRead = useRef<AbortController | null>(null)
  useLayoutEffect(() => {
    setReading(false)
    setFileError('')
    setDragging(false)
    return () => {
      fileRead.current?.abort()
      fileRead.current = null
    }
  }, [editing, attachmentsBlocked, attachments.length, localFiles, localChoice?.connection, directChatGPT, planAccountKey])

  function updateImage(file: LocalImageDraft, text: string | null | undefined) {
    try {
      onAttachmentsChange(changeImageMode(attachments, file, text))
      setFileError('')
    } catch (error) {
      return error instanceof Error ? error.message : 'Could not update the image. Reopen the preview.'
    }
  }

  async function attach(files: File[]) {
    if (attachmentsBlocked || fileRead.current || !files.length) return
    const request = new AbortController()
    fileRead.current = request
    setReading(true)
    setFileError('')
    try {
      const destination = localFiles ? 'local' : directChatGPT ? 'chatgpt' : 'api'
      const next = await addFiles(attachments, files, destination, { signal: request.signal, selectRange })
      if (!request.signal.aborted && next !== attachments) onAttachmentsChange(next)
    } catch (failure) {
      if (!request.signal.aborted) setFileError(failure instanceof Error ? failure.message : 'Could not read the files.')
    } finally {
      if (!request.signal.aborted) {
        fileRead.current = null
        setReading(false)
      }
    }
  }
  const efforts = plan ? planModel?.reasoningEfforts ?? [] : selection.list?.reasoning_efforts[model] ?? []
  const label = `Message ${assistantName}`
  const sendLabel = canvasCommand ? 'Open canvas' : onCancelEdit ? 'Send in new chat' : 'Send message'
  const localModelNotice = localChoice && !localChoice.model ? 'Select an installed model to continue.' : localChoice?.notice
  let fileNotice: string | undefined
  if (fileDestinationMismatch) {
    fileNotice = directChatGPT && hasChatGPTImages ? 'These images belong to another ChatGPT account. Switch back or remove them and attach them again.'
      : isChatGPT ? 'Remove attachments to send with ChatGPT or switch back to the original connection.'
      : 'These files were selected for a different connection. Switch back or remove them and attach them again.'
  } else if (hasImages || hasChatGPTImages) {
    if (imageNotice) fileNotice = imageNotice
    else if (canvasCommand) fileNotice = 'Remove the images to open Canvas, or ask a question about them.'
    else if (hasChatGPTImages) fileNotice = 'Sending shares these images with ChatGPT for this message. Redstein saves a local copy with the completed reply.'
    else if (needsReview) fileNotice = 'Open each image marked Review needed to check the text and choose Use text before sending.'
    else if (localChoice?.checking) fileNotice = 'Checking the selected model…'
    else if (localModelNotice) fileNotice = localModelNotice
    else if (!imageAllowed) fileNotice = 'This model cannot read images. Open a preview and choose Read printed text, switch to a local model with vision, or remove the images.'
    else fileNotice = localFileNotice(attachments)
  } else if (!canvasCommand && attachments.length) {
    if (localFiles) fileNotice = localFileNotice(attachments)
    else if (!plan) fileNotice = 'Sending saves these files locally and shares them with OpenAI.'
  }
  const fileDescription = showMode ? `${modeLabel} · ${fileNotice}` : fileNotice
  const attachTitle = localFiles ? 'Attach PNG, JPEG or WebP images, PDF, DOCX, XLSX, TXT, MD, CSV or JSON files · Up to 4 files, 10 MiB total'
    : chatGPTFiles ? 'Attach PNG, JPEG or WebP images · Up to 4 images, 10 MiB total'
    : plan ? `Attachments are unavailable with ${connectionLabel}.` : 'Attach files · Up to 4 files, 10 MB total'
  const planMessage = planNotice || (attachments.length && !localFiles && !directChatGPT ? `Remove attachments to send with ${connectionLabel}.`
    : codex ? 'Codex uses this chat’s saved messages. Text only.' : localModelNotice)
  const modelMessage = hasDraft && !model && !selection.loading
    ? selection.error || 'Select an available model to send your message.'
    : undefined
  const notice = canvasCommand || fileDestinationMismatch || hasImages || (hasChatGPTImages && imageNotice) ? undefined : imageNotice || (plan ? planMessage : modelMessage || planNotice) ||
    (apiImage ? 'OpenAI API charges apply separately from ChatGPT. Only this prompt goes to GPT Image.' : undefined)

  const form = (
    <form className="chat-composer" data-dragging={dragging || undefined}
      onDragOver={event => {
        if (!event.dataTransfer.types?.includes('Files') && !event.dataTransfer.files?.length) return
        event.preventDefault()
        event.dataTransfer.dropEffect = attachmentsBlocked || reading ? 'none' : 'copy'
        setDragging(!attachmentsBlocked && !reading)
      }}
      onDragLeave={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
      }}
      onDrop={event => {
        setDragging(false)
        if (!event.dataTransfer.files.length) return
        event.preventDefault()
        void attach(Array.from(event.dataTransfer.files))
      }}
      onSubmit={event => {
        event.preventDefault()
        if (canSend) onSend()
      }}>
      {!!attachments.length && <DraftFiles files={attachments} disabled={blocked}
        onImageMode={localFiles && !attachmentsBlocked && !reading ? updateImage : undefined}
        onRemove={index => {
          setFileError('')
          onAttachmentsChange(attachments.filter((_, i) => index !== i))
        }} />}
      <ComposerInput
        onPaste={event => {
          const files = Array.from(event.clipboardData.files)
          if (!files.length) return
          event.preventDefault()
          void attach(files.map(file => {
            if (!/^image\/(png|jpeg|webp)$/.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name)) return file
            return new File([file], `Screenshot.${file.type.slice(6)}`, { type: file.type })
          }))
        }}
        aria-label={label}
        aria-description={fileDescription}
        placeholder={imagePlaceholder ?? placeholder ?? `${label}…`}
        ref={inputRef}
        readOnly={preparing || historyBusy || (responding && !allowDraftWhileReplying)}
        value={question}
        onKeyDown={event => {
          if (event.key === 'Escape' && !historyBusy && !event.nativeEvent.isComposing) onCancelEdit?.()
          if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
          event.preventDefault()
          if (!event.repeat && canSend) event.currentTarget.form?.requestSubmit()
        }}
        onChange={onQuestionChange}
      />
      <div className="composer-actions">
        {!keepOriginalFiles && (
          <div className="file-picker">
            <input ref={picker} type="file" hidden multiple aria-label="Choose attachments"
              accept={localFiles ? acceptedLocalFiles : directChatGPT ? acceptedImages : acceptedFiles}
              disabled={attachmentsBlocked || reading} onChange={event => {
                void attach(Array.from(event.currentTarget.files ?? []))
                event.currentTarget.value = ''
              }} />
            <AttachButton aria-description={fileDescription} title={fileDescription ? `${attachTitle}\n${fileDescription}` : attachTitle}
              disabled={attachmentsBlocked || reading} onClick={() => picker.current?.click()} />
          </div>
        )}
        <ModelPicker key={editing ? 'edit' : 'chat'} apiOnly={editing} selection={selection} model={model} onChoose={onModelChange}
          disabled={pending || modelLocked} linkedAccountKey={linkedAccountKey}
          localOnly={localOnly} allowLlama={allowLlama} apiAllowed={apiAllowed} localChoice={localChoice} onLocalModelChange={onLocalModelChange}
          planModel={planModel} planAccountKey={planAccountKey} isChatGPT={isChatGPT}
          onPlanModelChange={onPlanModelChange} onPlanCatalogChange={onPlanCatalogChange} />
        {(planModel || model) && effort && efforts.includes(effort) && (
          <IntelligencePicker choices={efforts} effort={effort} disabled={pending || (plan && !planAccountKey)} onChoose={onEffortChange} />
        )}
        <SpeedPicker choices={speeds} speed={speed} disabled={pending || (plan && !planAccountKey)} onChoose={chooseSpeed} />
        {responding || preparationPhase === 'loading' ? (
          <button type="button" aria-label={stopLabel} title={stopLabel} disabled={historyBusy} onClick={onStop}>
            <span className="stop-icon" aria-hidden="true" />
          </button>
        ) : (
          <SendButton label={sendLabel} title={canvasCommand && !hasImages && !hasChatGPTImages ? 'Open Canvas locally without sending a message' : fileDescription} disabled={!canSend} />
        )}
      </div>
    </form>
  )

  return (
    <div className="composer-area">
      {form}
      {dialog}
      <div className="composer-notices">
        {!canvasCommand && !fileDestinationMismatch && imageAllowed && !localOnly && !pending && localChoice?.model && (
          <span role="status">Sending with this model will permanently limit this chat to Local and Uncensored models.</span>
        )}
        {!pending && (localFiles || hasChatGPTImages || fileDestinationMismatch) && fileNotice && (
          <span role="status">{showMode && <><strong>{modeLabel}</strong> · </>}{fileNotice}</span>
        )}
        {onCancelEdit && (
          <div className="editing-message">
            Editing message · Sends in a new chat
            <button type="button" disabled={historyBusy} onClick={onCancelEdit}>Cancel edit</button>
          </div>
        )}
        {keepOriginalFiles && <span>Sending this edit shares the original files with OpenAI again.</span>}
        {reading && !dialog && <span role="status">Reading files…</span>}
        {fileError && <span role="alert">{fileError}</span>}
        {(error || onRetrySave) && (
          <div className="composer-notice">
            {error && <span role="alert">{error}</span>}
            {usageLimit && <ManageChatGPTUsage className="composer-recovery" />}
            {onRetrySave && (
              <button type="button" className="composer-recovery" disabled={historyBusy} onClick={onRetrySave}>
                Retry saving reply
              </button>
            )}
          </div>
        )}
        {!checkingConnection && !usageLimit && notice && (
          <div className="composer-notice">
            <span role="status">{notice}</span>
            {planRecovery && (
              <button type="button" className="composer-recovery" disabled={blocked} onClick={planRecovery.refresh}>
                {planRecovery.label}
              </button>
            )}
            {onBindAccount && (
              <button type="button" className="composer-recovery" onClick={onBindAccount}>Continue with this account</button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
