import { AttachButton, ComposerInput, SendButton } from '../chat/composer/ChatComposer'
import { CodexModelPicker, IntelligencePicker } from '../chat/models/ModelPicker'
import { SpeedPicker } from '../chat/models/SpeedPicker'
import type { useCodingSession } from './useCodingSession'
import type { DraftFile } from './useCodingDraftFiles'

type CodingComposerProps = {
  session: ReturnType<typeof useCodingSession>
  hasProject: boolean
  files: DraftFile[]
  openFiles: () => void
  clearFiles: () => void
}

export function CodingComposer({ session, hasProject, files, openFiles, clearFiles }: CodingComposerProps) {
  const { question, changeQuestion, busy, pending, historyBusy, error, retrySave, canSend, model } = session
  const stopLabel = session.canSkipAnimation ? 'Skip animation' : 'Stop response'
  const notice = files.length ? 'Files are local only. Clear attachments to send a text message.'
    : !hasProject ? 'Choose a Coding project before sending.'
    : !model && !session.localChoice && !session.apiModel ? 'Select a model before sending.' : undefined

  return (
    <>
      <form className="chat-composer" onSubmit={event => {
        event.preventDefault()
        session.send()
      }}>
        {files.length > 0 && (
          <div className="coding-attachments" role="group" aria-label="Attached files">
            <div className="coding-attachment-list">
              {files.map(({ source, path }) => (
                <span key={source + '/' + path} title={source + '\\' + path.replaceAll('/', '\\')}>
                  <small>{source.split('\\').at(-1)}</small>
                  <bdi>{path}</bdi>
                </span>
              ))}
            </div>
            <button type="button" onClick={clearFiles}>Clear attachments</button>
          </div>
        )}
        <ComposerInput aria-label="Coding message" placeholder="Describe what you want to build…"
          value={question} onChange={changeQuestion}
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
            apiModel={session.apiModel} onChooseApi={session.chooseApi}
            localChoice={session.localChoice} localOnly={session.localOnly} onChooseLocal={session.chooseLocal}
            onChoose={session.choose} onCatalog={session.onCatalog} />
          {session.effort && (
            <IntelligencePicker choices={session.levels} effort={session.effort}
              disabled={busy} onChoose={session.chooseEffort} />
          )}
          <SpeedPicker choices={session.speeds} speed={session.speed} disabled={busy} onChoose={session.chooseSpeed} />
          {pending ? (
            <button type="button" aria-label={stopLabel} title={stopLabel} onClick={session.stop}>
              <span className="stop-icon" aria-hidden="true" />
            </button>
          ) : <SendButton disabled={!canSend} title={notice} />}
        </div>
      </form>
      <div className="composer-notices">
        {session.finishing && <span role="status">Finishing…</span>}
        {error && <span role="alert">{error}</span>}
        {retrySave && <button type="button" className="composer-recovery" disabled={historyBusy}
          onClick={retrySave}>Retry saving reply</button>}
        {(files.length > 0 || (!error && question.trim())) && notice && <span role="status">{notice}</span>}
      </div>
    </>
  )
}
