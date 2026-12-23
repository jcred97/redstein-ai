import { useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ChatSummary, Exchange, LlamaPreview } from '../../bridge/chat'
import type { Project, ProjectWorkspace } from '../../bridge/projects'
import { Dialog } from '../../shared/ui/Dialog'
import { isOllama, isUncensored } from '../models/localConnections'
import './ContinueLlama.css'

type Props = {
  chat: ChatSummary
  exchanges: Exchange[]
  project?: Project
  workspace: ProjectWorkspace
  onCreated: (chat: ChatSummary) => void
}

function release(token: string) {
  void window.desktopChats.cancelLlama(token).catch(() => {})
}

export function ContinueLlama({ chat, exchanges, project, workspace, onCreated }: Props) {
  const title = useId()
  const [open, setOpen] = useState(false)
  const [preview, setPreview] = useState<LlamaPreview>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const revision = useRef(0)
  const token = useRef<string | undefined>(undefined)

  function discard() {
    revision.current++
    if (token.current) release(token.current)
    token.current = undefined
  }

  useLayoutEffect(() => discard, [chat.id])

  if (chat.provider !== 'ollama' || !isOllama(chat.connection) || chat.mode !== 'chat' ||
      (chat.projectId ?? null) !== (project?.id ?? null) || (workspace === 'coding' && !project)) return null
  const saved = exchanges.filter(turn => turn.activity?.at(-1)?.stage !== 'stopped')
  if (saved.at(-1)?.connection !== chat.connection || saved.some(turn => !isOllama(turn.connection) ||
      !turn.model || !turn.reply.trim() || !turn.question.trim() || turn.attachments?.length)) return null
  const uncensored = isUncensored(chat.connection)

  function close() {
    discard()
    setOpen(false)
    setBusy(false)
    setPreview(undefined)
    setError('')
  }

  async function review() {
    const current = ++revision.current
    setOpen(true)
    const result = await window.desktopChats.previewLlama(chat.id, workspace)
      .catch(() => ({ error: 'Could not check this chat. Close and try again.' }))
    if (current !== revision.current) {
      if ('token' in result) release(result.token)
      return
    }
    if ('error' in result) return setError(result.error)
    token.current = result.token
    if (result.projectId !== (project?.id ?? null) || result.turnCount !== saved.length ||
        result.sourceModel !== saved.at(-1)?.model || (uncensored && !result.localOnly) ||
        (chat.localOnly && !result.localOnly)) {
      discard()
      return setError('The saved chat changed. Reopen it and try again.')
    }
    setPreview(result)
  }

  async function confirm() {
    if (busy || !preview || preview.token !== token.current) return
    setBusy(true)
    const current = revision.current
    const result = await window.desktopChats.continueLlama(preview.token)
      .catch(() => ({ error: 'Could not confirm the copy. Check recent chats before trying again.' }))
    if (current !== revision.current) return
    setBusy(false)
    if ('error' in result) {
      discard()
      setPreview(undefined)
      return setError(result.error)
    }
    token.current = undefined
    if (!result.id || result.id === chat.id || result.provider !== 'llama.cpp' || result.mode !== 'chat' ||
        result.connection !== (uncensored ? 'llama-cpp-uncensored' : 'llama-cpp') ||
        result.localOnly !== preview.localOnly || (result.projectId ?? null) !== preview.projectId) {
      setPreview(undefined)
      return setError('Could not verify the new chat. Check recent chats before trying again.')
    }
    close()
    onCreated(result)
  }

  return (
    <>
      <button type="button" className="continue-llama" onClick={review}>Continue in llama.cpp</button>
      {open && createPortal(
        <Dialog className="name-dialog llama-review" aria-labelledby={title} busy={busy} onCancel={close}>
          <h2 id={title}>Continue in llama.cpp?</h2>
          {error ? <p role="alert">{error}</p> : !preview ? <p role="status">Checking local weights and history…</p> : (
            <>
              <p>Copy {preview.turnCount} saved {preview.turnCount === 1 ? 'exchange' : 'exchanges'} from{' '}
                “{chat.title}” into a new {workspace === 'coding' ? 'Coding' : 'Ask Redstein'} chat{project && <> in <strong>{project.name}</strong></>}.</p>
              <p><strong>{preview.sourceModel}</strong> → <strong>{preview.targetName}</strong> · {uncensored ? 'Uncensored' : 'Standard'}</p>
              <p>The loaded weights match the current Ollama tag. The tag may have pointed to different weights when you chatted.</p>
              {preview.localOnly && <p>The local-only lock stays in effect.</p>}
              <p>The original chat, draft and files stay in place. Creating the copy sends no prompt.</p>
            </>
          )}
          <footer>
            <button type="button" disabled={busy} onClick={close}>{error ? 'Close' : 'Cancel'}</button>
            {!error && <button type="button" className="confirm-rename" disabled={busy || !preview}
              onClick={confirm}>{busy ? 'Creating copy…' : 'Create copy'}</button>}
          </footer>
        </Dialog>, document.body)}
    </>
  )
}
