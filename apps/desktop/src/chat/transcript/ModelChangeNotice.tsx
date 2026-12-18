import { memo, useId, useRef } from 'react'
import { modelName } from '../../shared/modelName'
import { ollamaModelName } from '../models/ollamaModelLabels'

export const ModelChangeNotice = memo(function ModelChangeNotice({ from, to, fromLocal, toLocal }: {
  from: string; to: string; fromLocal: boolean; toLocal: boolean
}) {
  const id = useId()
  const tip = useRef<HTMLSpanElement>(null)
  return (
    <div className="model-change" role="note">
      <span>Model changed from <strong>{fromLocal ? ollamaModelName(from) : modelName(from)}</strong> to <strong>{toLocal ? ollamaModelName(to) : modelName(to)}</strong>.</span>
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
