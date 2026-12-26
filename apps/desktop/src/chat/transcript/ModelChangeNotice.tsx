import { memo, useEffect, useId, useRef, useState } from 'react'
import type { Exchange } from '../../bridge/chat'
import type { LocalModel } from '../../bridge/localModels'
import { localModelName } from '../../shared/modelName'
import { isLlama, isUncensored } from '../models/localConnections'

export function useLocalModelLabels(exchanges: Exchange[]) {
  const [models, setModels] = useState<LocalModel[]>([])
  const last = exchanges.at(-1)
  const selected = exchanges.length > 1 && isLlama(last?.connection) ? last?.model : undefined
  useEffect(() => {
    if (!selected || !window.localModelLibrary) return
    let cancelled = false
    void window.localModelLibrary.list().then(result => {
      if (!cancelled && 'models' in result) setModels(result.models)
    }).catch(() => {})
    return () => { cancelled = true }
  }, [selected])
  return (turn: Exchange) => {
    const category = isUncensored(turn.connection) ? 'uncensored' : 'standard'
    const entry = models.find(item => item.id === turn.model && item.category === category)
    if (entry) return localModelName(entry)
    return (category === 'standard' ? 'Local' : 'Uncensored') + ' · ' + turn.model?.slice(0, 8)
  }
}

export const ModelChangeNotice = memo(function ModelChangeNotice({ from, to }: { from: string; to: string }) {
  const id = useId()
  const tip = useRef<HTMLSpanElement>(null)
  return (
    <div className="model-change" role="note">
      <span>Model changed from <strong>{from}</strong> to <strong>{to}</strong>.</span>
      <button type="button" aria-label="About model changes" aria-describedby={id}
        onMouseEnter={() => tip.current?.showPopover()}
        onMouseLeave={event => { if (!event.currentTarget.matches(':focus')) tip.current?.hidePopover() }}
        onFocus={() => tip.current?.showPopover()}
        onBlur={() => tip.current?.hidePopover()}
        onKeyDown={event => { if (event.key === 'Escape') tip.current?.hidePopover() }}
        onClick={() => tip.current?.showPopover()}>
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
          <circle cx="8" cy="8" r="6.5" />
          <path d="M8 7.5v3.5M8 5v.5" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </button>
      <span id={id} ref={tip} role="tooltip" popover="manual">
        Switching models mid-chat may affect response quality and style.
      </span>
    </div>
  )
})
