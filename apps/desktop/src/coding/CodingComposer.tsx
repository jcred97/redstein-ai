import { AttachButton, ComposerInput, SendButton } from '../chat/composer/ChatComposer'
import { CodexModelPicker, IntelligencePicker } from '../chat/models/ModelPicker'
import { SpeedPicker } from '../chat/models/SpeedPicker'
import type { useCodingSession } from './useCodingSession'

type CodingComposerProps = {
  session: ReturnType<typeof useCodingSession>
  hasProject: boolean
}

export function CodingComposer({ session, hasProject }: CodingComposerProps) {
  const { question, changeQuestion, busy, bound, pending, historyBusy, error, retrySave, canSend, model } = session
  const stopLabel = session.canSkipAnimation ? 'Skip animation' : 'Stop response'
  const notice = !hasProject ? 'Choose a Coding project before sending.'
    : !model && !session.localModel && !session.apiModel ? 'Select a model before sending.' : undefined

  return (
    <>
      <form className="chat-composer" onSubmit={event => {
        event.preventDefault()
        session.send()
      }}>
        <ComposerInput aria-label="Coding message" placeholder="Describe what you want to build…"
          value={question} readOnly={!!pending || historyBusy} onChange={changeQuestion}
          onKeyDown={event => {
            if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return
            event.preventDefault()
            if (!event.repeat && canSend) event.currentTarget.form?.requestSubmit()
          }} />
        <div className="composer-actions">
          <div className="file-picker">
            <AttachButton disabled title="Coding currently supports text only." />
          </div>
          <CodexModelPicker model={model} disabled={busy || bound}
            apiModel={session.apiModel} onChooseApi={session.chooseApi}
            localModel={session.localModel} localOnly={session.localOnly} onChooseLocal={session.chooseLocal}
            onChoose={session.choose} onCatalog={session.onCatalog} />
          {session.effort && (
            <IntelligencePicker choices={session.levels} effort={session.effort}
              disabled={busy} onChoose={session.chooseEffort} />
          )}
          {session.speeds.length > 0 && (
            <SpeedPicker choices={session.speeds} speed={session.speed} disabled={busy} onChoose={session.chooseSpeed} />
          )}
          {(session.localModel || session.apiModel) && (
            <span className="composer-connection" role="group" aria-label="Chat connection">
              {session.localModel ? 'Uncensored · Local' : 'OpenAI API · Codex'}
            </span>
          )}
          {pending ? (
            <button type="button" aria-label={stopLabel} title={stopLabel} onClick={session.stop}>
              <span className="stop-icon" aria-hidden="true" />
            </button>
          ) : <SendButton disabled={!canSend} title={notice} />}
        </div>
      </form>
      <div className="composer-notices">
        {error && <span role="alert">{error}</span>}
        {retrySave && <button type="button" className="composer-recovery" disabled={historyBusy}
          onClick={retrySave}>Retry saving reply</button>}
        {!error && question.trim() && notice && <span role="status">{notice}</span>}
      </div>
    </>
  )
}
