import { useEffect, useRef, useState, type ComponentProps, type ComponentType, type Ref } from 'react'
import type { Attachment } from '../../bridge/attachments'
import type { Project } from '../../bridge/projects'
import { ManageChatGPTUsage } from '../../shared/ui/ManageChatGPTUsage'
import { acceptedFiles, addFiles } from '../attachments/attachmentFiles'
import { DraftFiles } from '../attachments/Attachments'
import { IntelligencePicker, ModelPicker, type PlanPickerProps } from '../models/ModelPicker'
import { canSendLocal, isUncensored } from '../models/localConnections'
import { SpeedPicker } from '../models/SpeedPicker'
import type { Speed } from '../../bridge/models'
import type { ChatModelSelection } from '../models/useChatModel'
import { ComposerSelectors, type ComposerSelectorsProps } from './ComposerSelectors'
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
  ProjectContextBar: ComponentType<{
    project: Project
    disabled: boolean
    attachments: Attachment[]
    onAdd: (instructions: string, files: Attachment[]) => void
  }>
  canvasOpen: boolean
  onCanvas: () => void
  onDraftDocument?: () => void
  selectors: ComposerSelectorsProps
  project?: Project
  attachments: Attachment[]
  onAttachmentsChange: (files: Attachment[]) => void
  keepOriginalFiles?: boolean
  placeholder?: string
  assistantName?: string
  inputRef: Ref<HTMLTextAreaElement>
  question: string
  pending: boolean
  preparing?: boolean
  onCancelPreparation?: () => void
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
  ProjectContextBar, project, selectors, canvasOpen, onCanvas, onDraftDocument,
  attachments, onAttachmentsChange, keepOriginalFiles,
  placeholder, assistantName = 'Redstein', inputRef, question, pending: responding, historyBusy, error,
  preparing = false, onCancelPreparation,
  selection, model, effort, onQuestionChange, onModelChange, onEffortChange, onSend, onStop, onRetrySave, onCancelEdit,
  speeds, speed, chooseSpeed,
  checkingConnection, planTurn, planRecovery, usageLimit, onBindAccount, planModel, planAccountKey, linkedAccountKey, planNotice, onPlanModelChange, onPlanCatalogChange,
  isChatGPT, planMode, localChoice, localOnly, allowLlama, apiAllowed, onLocalModelChange,
}: ChatComposerProps) {
  const picker = useRef<HTMLInputElement>(null)
  const [reading, setReading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [fileError, setFileError] = useState('')
  const editing = !!onCancelEdit
  const plan = !!localChoice || isChatGPT
  const codex = isChatGPT && planMode === 'codex'
  const connectionLabel = localChoice ? 'llama.cpp' : 'ChatGPT'
  const pending = responding || preparing
  const blocked = pending || historyBusy || !!onRetrySave || !!keepOriginalFiles
  const modelLocked = !!planTurn && (blocked || (!onPlanModelChange && !onLocalModelChange))
  const attachmentsBlocked = blocked || plan
  const hasDraft = Boolean(question.trim())
  const textReady = localChoice ? canSendLocal(localChoice) : !!planModel && !!planAccountKey
  const ready = plan ? textReady && !attachments.length && !editing : !!model
  const canSend = ready && hasDraft && !reading && !pending && !historyBusy && !onRetrySave
  const generation = useRef(0)
  useEffect(() => {
    setReading(false)
    setFileError('')
    return () => { generation.current++ }
  }, [editing, attachmentsBlocked])

  async function attach(files: File[]) {
    if (attachmentsBlocked || reading || !files.length) return
    const request = ++generation.current
    setReading(true)
    setFileError('')
    try {
      const next = await addFiles(attachments, files)
      if (generation.current === request) onAttachmentsChange(next)
    } catch (failure) {
      if (generation.current === request) setFileError(failure instanceof Error ? failure.message : 'Could not read the files.')
    } finally {
      if (generation.current === request) setReading(false)
    }
  }
  const efforts = plan ? planModel?.reasoningEfforts ?? [] : selection.list?.reasoning_efforts[model] ?? []
  const label = `Message ${assistantName}`
  const sendLabel = onCancelEdit ? 'Send in new chat' : 'Send message'
  const fileNotice = !plan && attachments.length
    ? 'Sending saves these files locally and shares them with OpenAI.'
    : undefined
  const planMessage = planNotice || (attachments.length ? `Remove attachments to send with ${connectionLabel}.`
    : codex ? 'Codex uses this chat’s saved messages. Text only.'
    : localChoice && !localChoice.model ? 'Select an installed model to continue.' : undefined)
  const modelMessage = hasDraft && !model && !selection.loading
    ? selection.error || 'Select an available model to send your message.'
    : undefined
  const notice = plan ? planMessage : modelMessage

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
      {!!attachments.length && <DraftFiles files={attachments} disabled={blocked || reading}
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
        aria-description={fileNotice}
        placeholder={placeholder ?? `${label}…`}
        ref={inputRef}
        readOnly={pending || historyBusy}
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
            <input ref={picker} type="file" hidden multiple aria-label="Choose attachments" accept={acceptedFiles}
              disabled={attachmentsBlocked || reading} onChange={event => {
                void attach(Array.from(event.currentTarget.files ?? []))
                event.currentTarget.value = ''
              }} />
            <AttachButton aria-description={fileNotice}
              title={plan ? `Attachments are unavailable with ${connectionLabel}.` :
                fileNotice ? `Attach files · Up to 4 files, 10 MB total\n${fileNotice}` : 'Attach files · Up to 4 files, 10 MB total'}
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
        {responding && !preparing ? (
          <button type="button" aria-label="Stop response" title="Stop response" disabled={historyBusy} onClick={onStop}>
            <span className="stop-icon" aria-hidden="true" />
          </button>
        ) : (
          <SendButton label={sendLabel} title={fileNotice} disabled={!canSend} />
        )}
      </div>
    </form>
  )

  return (
    <div className="composer-area">
      <div className="composer-tools">
        <ComposerSelectors {...selectors} disabled={selectors.disabled || blocked || reading || editing} />
        {project && <button type="button" className="canvas-trigger" onClick={onCanvas}
          aria-label={canvasOpen ? 'Hide canvas' : 'Open canvas'} aria-expanded={canvasOpen}
          disabled={selectors.disabled || preparing} title={canvasOpen ? 'Hide canvas' : 'Open canvas'}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none"
            stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="3" width="16" height="14" rx="2" />
            <path d="M8 3v14m3-10h4m-4 3h4" />
          </svg>
          Canvas
        </button>}
        {project && !editing && (
          <button type="button" className="canvas-trigger" aria-label="Draft in Canvas"
            disabled={!onDraftDocument || !canSend || selectors.disabled}
            title={!onDraftDocument ? 'Save or discard your Canvas edits first.'
              : !hasDraft ? 'Describe the document you want in the message box.'
              : 'Send this message to the selected model and open the draft in Canvas.'}
            aria-description={fileNotice} onClick={onDraftDocument}>
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none"
              stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 3H4a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-5M8 12l1-3 7-7 2 2-7 7-3 1Z" />
            </svg>
            Draft in Canvas
          </button>
        )}
        {project && <ProjectContextBar key={project.id} project={project} disabled={attachmentsBlocked || reading || selectors.disabled}
          attachments={attachments} onAdd={(instructions, files) => {
            setFileError('')
            onAttachmentsChange(files)
            if (instructions) onQuestionChange(question.trim() ? `${question.trimEnd()}\n\n${instructions}` : instructions)
            requestAnimationFrame(() => picker.current?.form?.querySelector('textarea')?.focus())
          }} />}
      </div>
      {form}
      <div className="composer-notices">
        {!localOnly && !pending && isUncensored(localChoice?.connection) && (
          <span role="status">Sending with an Uncensored or Abliterated model will permanently limit this chat to local models.</span>
        )}
        {onCancelEdit && (
          <div className="editing-message">
            Editing message · Sends in a new chat
            <button type="button" disabled={historyBusy} onClick={onCancelEdit}>Cancel edit</button>
          </div>
        )}
        {keepOriginalFiles && <span>Sending this edit shares the original files with OpenAI again.</span>}
        {reading && <span role="status">Reading files…</span>}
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
        {(preparing || (!checkingConnection && !usageLimit)) && notice && (
          <div className="composer-notice">
            <span role="status">{notice}</span>
            {preparing && onCancelPreparation && (
              <button type="button" className="composer-recovery" onClick={onCancelPreparation}>Cancel</button>
            )}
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
