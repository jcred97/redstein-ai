import { useLayoutEffect, useRef, useState } from 'react'
import type { LocalModel, LocalModelLibrary } from '../../bridge/localModels'

type Props = {
  library: LocalModelLibrary
  model: LocalModel
  close: () => void
  finish: (models?: LocalModel[]) => void
}

export function CopyOllamaModel({ library, model, close, finish }: Props) {
  const active = useRef<{ id: string; cancelling: boolean } | undefined>(undefined)
  const [phase, setPhase] = useState<'review' | 'copying' | 'cancelling'>('review')
  const [percent, setPercent] = useState<number>()
  const [error, setError] = useState('')
  const size = model.size >= 2 ** 30 ? (model.size / 2 ** 30).toFixed(1) + ' GiB' : Math.ceil(model.size / 2 ** 20) + ' MiB'

  useLayoutEffect(() => {
    const unsubscribe = library.onCopyProgress(progress => {
      if (progress.requestId === active.current?.id && Number.isFinite(progress.percent)) {
        setPercent(Math.max(0, Math.min(100, Math.floor(progress.percent))))
      }
    })
    return () => {
      unsubscribe()
      const request = active.current
      active.current = undefined
      if (request && !request.cancelling) void library.cancelCopy(request.id).catch(() => {})
    }
  }, [library])

  async function copy() {
    if (active.current) return
    const id = crypto.randomUUID()
    active.current = { id, cancelling: false }
    setError('')
    setPercent(undefined)
    setPhase('copying')
    const result = await library.copyToRedstein(model.id, id)
      .catch(() => ({ error: 'Could not confirm the copy. Refresh the library before trying again.' }))
    if (active.current?.id !== id) return
    active.current = undefined
    if ('error' in result) {
      setPhase('review')
      setError(result.error)
    } else finish('models' in result ? result.models : undefined)
  }

  async function cancel() {
    const request = active.current
    if (!request || request.cancelling) return
    request.cancelling = true
    setPhase('cancelling')
    setError('')
    try {
      await library.cancelCopy(request.id)
    } catch {
      if (active.current !== request) return
      request.cancelling = false
      setPhase('copying')
      setError('Could not confirm cancellation. Try again or wait for the copy to finish.')
    }
  }

  return (
    <>
      {phase === 'review' ? (
        <>
          <p>Choose a local folder outside Ollama’s model store for a separate GGUF file (about {size}). Redstein will verify the copy and use it
            for this library entry and its llama.cpp chats. The model name and category stay the same.</p>
          <p>Ollama keeps its original file. Removing this library entry leaves both files on disk.</p>
          <div className="provider-actions">
            <button type="button" onClick={close}>Cancel</button>
            <button type="button" className="provider-save" onClick={copy}>Choose folder…</button>
          </div>
        </>
      ) : (
        <>
          <p role="status">{phase === 'cancelling' ? 'Cancelling copy…'
            : percent === undefined ? 'Waiting for a folder…' : 'Copying and verifying the GGUF file · ' + percent + '%'}</p>
          <progress aria-label="Copy and verification progress" max={100} value={percent} />
          {phase === 'copying' && percent !== 100 && <small>Leaving Local settings cancels the copy.</small>}
          <div className="provider-actions">
            <button type="button" disabled={phase === 'cancelling' || percent === 100} onClick={cancel}>Cancel copy</button>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  )
}
