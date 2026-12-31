import { useLayoutEffect, useState, type ReactNode } from 'react'
import { AttachButton, ComposerInput, SendButton } from '../chat/composer/ChatComposer'
import { CodexModelPicker, IntelligencePicker } from '../chat/models/ModelPicker'
import { SpeedPicker } from '../chat/models/SpeedPicker'
import { ReplyActivity } from '../chat/transcript/ReplyActivity'
import { isLlama } from '../chat/models/localConnections'
import type { useCodingSession } from './useCodingSession'
import type { DraftFile } from './useCodingDraftFiles'
import { CodingAttachments } from './CodingAttachments'
import { ConfirmFileSend } from './ConfirmFileSend'
import { ExploreRepository, type Exploration } from './ExploreRepository'

type CodingComposerProps = {
  children: ReactNode
  session: ReturnType<typeof useCodingSession>
  projectId?: string
  files: DraftFile[]
  removeFile: (file: DraftFile) => void
  openFiles: () => void
  clearFiles: () => void
}

export function CodingComposer({ session, projectId, files, openFiles, clearFiles, removeFile, children }: CodingComposerProps) {
  const hasProject = !!projectId
  const { question, changeQuestion, busy, pending, historyBusy, error, retrySave, canSend, model } = session
  const [review, setReview] = useState<'explore' | 'manual' | Exploration>()
  const llama = isLlama(session.localChoice?.connection)
  const destination = llama ? 'Local · ' + session.localChoice?.displayName
    : session.apiModel ? 'OpenAI API · ' + session.apiModel
    : 'OpenAI via ChatGPT · ' + model?.displayName
  const notice = files.length > 10 ? 'Attach up to 10 files per message.'
    : !hasProject ? 'Choose a Coding project before sending.'
    : !model && !session.localChoice && !session.apiModel ? 'Select a model before sending.' : undefined

  useLayoutEffect(() => {
    setReview(undefined)
  }, [projectId, files, question, destination, session.accountKey, session.explorationAccount,
    session.localChoice?.connection, session.localChoice?.model, canSend])

  function sendDraft() {
    if (files.length) setReview('manual')
    else {
      setReview(undefined)
      session.send()
    }
  }

  return (
    <>
      <div className="coding-project-bar">
        {children}
        {hasProject && <button type="button" className="coding-explore" disabled={!canSend || files.length >= 10}
          title="Type a question to explore project files for this message" onClick={() => setReview('explore')}>
          Explore
        </button>}
      </div>
      {review === 'explore' && projectId && canSend && (
        <ExploreRepository projectId={projectId} question={question.trim()} files={files}
          destination={destination} connection={session.localChoice?.connection ?? (session.apiModel ? 'openai-api' : 'chatgpt')}
          accountKey={session.explorationAccount} chatId={session.chatId}
          send={accessId => {
            setReview(undefined)
            if (!files.length) session.send({ accessId })
          }}
          cancel={() => setReview(undefined)} skip={sendDraft} complete={setReview} />
      )}
      {review && review !== 'explore' && projectId && canSend && (
        <ConfirmFileSend projectId={projectId} files={files} destination={destination}
          exploration={review === 'manual' ? undefined : review}
          question={question.trim()} local={llama ? 'llama.cpp' : undefined}
          cancel={() => setReview(undefined)}
          confirm={reviewed => {
            setReview(undefined)
            session.send({ contextFiles: reviewed }, review === 'manual' ? undefined : review.files)
          }} />
      )}
      <form className="chat-composer" onSubmit={event => {
        event.preventDefault()
        if (!canSend || review) return
        if (!files.length && /\b(repo(?:sitory)?|codebase|(?:this|my|our) (?:project|workspace|folder))\b/i.test(question)) {
          setReview('explore')
        } else sendDraft()
      }}>
        {files.length > 0 && (
          <CodingAttachments projectId={projectId} files={files} busy={busy} remove={removeFile} clear={clearFiles} />
        )}
        <ComposerInput aria-label="Coding message" placeholder="Describe what you want to build…"
          value={session.loadingModel ? '' : question} readOnly={session.loadingModel} onChange={changeQuestion}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
            event.preventDefault()
            if (!event.repeat && canSend) event.currentTarget.form?.requestSubmit()
          }} />
        <div className="composer-actions">
          <div className="file-picker">
            <AttachButton disabled={!hasProject || busy} onClick={openFiles}
              title={hasProject ? 'Choose files from this project' : 'Choose a Coding project first.'} />
          </div>
          <CodexModelPicker model={model} disabled={busy}
            lockedConnection={session.lockedConnection} linkedAccountKey={session.accountKey ?? undefined}
            apiSelected={session.apiSelected} apiModel={session.apiModel} onChooseApi={session.chooseApi}
            localChoice={session.localChoice} localOnly={session.localOnly} onChooseLocal={session.chooseLocal}
            onChoose={session.choose} onCatalog={session.onCatalog} />
          {session.effort && (
            <IntelligencePicker choices={session.levels} effort={session.effort}
              disabled={busy} onChoose={session.chooseEffort} />
          )}
          <SpeedPicker choices={session.speeds} speed={session.speed} disabled={busy} onChoose={session.chooseSpeed} />
          {pending || session.loadingModel ? (
            <button type="button" aria-label={session.loadingModel ? 'Stop loading model' : 'Stop response'}
              title={session.loadingModel ? 'Stop loading model' : 'Stop response'} onClick={session.stop}>
              <span className="stop-icon" aria-hidden="true" />
            </button>
          ) : <SendButton disabled={!canSend} title={notice ?? (files.length ? 'Review before sending' : undefined)} />}
        </div>
      </form>
      <div className="composer-notices">
        {session.failedActivity && <ReplyActivity events={session.failedActivity} />}
        {error && <span role="alert">{error}</span>}
        {!error && session.localChoice?.notice && <span role="status">{session.localChoice.notice}</span>}
        {!session.localOnly && !busy && session.localChoice?.model && (
          <span role="status">Sending with this model will permanently limit this chat to Local and Uncensored models.</span>
        )}
        {!!files.length && !busy && !notice && !error && <span>Send opens a file review before sharing with {destination}.</span>}
        {retrySave && <button type="button" className="composer-recovery" disabled={historyBusy}
          onClick={retrySave}>Retry saving reply</button>}
        {(files.length > 0 || (!error && question.trim())) && notice && <span role="status">{notice}</span>}
      </div>
    </>
  )
}
