import { memo, useEffect, useId, useState } from 'react'
import type { ActivityEvent } from '../../bridge/chat'
import { WorkingDots } from '../../shared/ui/WorkingDots'

const labels = {
  creatingImage: 'Creating image',
  loadingModel: 'Loading model',
  started: 'Request started',
  verifying: 'Checking project and chat',
  reading: 'Checking attached files',
  requesting: 'Waiting for model',
  thinking: 'Working',
  compacting: 'Compacting conversation',
  searching: 'Searching the web',
  writing: 'Writing reply',
  finishing: 'Closing Codex',
  received: 'Reply received',
  saving: 'Saving reply',
  saved: 'Reply saved',
  'save-failed': 'Save failed',
  failed: 'Request failed',
  stopped: 'Response stopped',
}

function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

type DisplayEvent = ActivityEvent | { stage: 'loadingModel'; at: number }

export const ReplyActivity = memo(function ReplyActivity({ events }: { events: DisplayEvent[] }) {
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  const start = events[0].at
  const latest = events[events.length - 1]
  const stopped = latest.stage === 'stopped'
  const failed = latest.stage === 'failed' || latest.stage === 'save-failed'
  const done = stopped || failed || latest.stage === 'received' || latest.stage === 'saved'
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (done) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [done])

  const duration = latest.at - start
  const status = latest.stage === 'started' ? 'Working' : labels[latest.stage]
  const time = duration < 1000 ? '<1s' : elapsed(duration)
  const summary = failed ? status : stopped ? 'Stopped' :
    latest.stage === 'saved' ? `Reply saved · ${time}` : `Worked for ${time}`
  return (
    <div className="reply-activity" data-done={done}>
      <button type="button" aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(!expanded)}>
        {failed ? (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#ffaaaa" strokeWidth="1.5" aria-hidden="true">
            <circle cx="8" cy="8" r="6.5" />
            <path d="M8 4v5m0 1.5V12" />
          </svg>
        ) : stopped ? (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <rect x="3" y="3" width="10" height="10" rx="2" />
          </svg>
        ) : done ? (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#86cba7" strokeWidth="1.5" aria-hidden="true">
            <circle cx="8" cy="8" r="6.5" />
            <path d="m5 8 2 2 4-4" />
          </svg>
        ) : <WorkingDots />}
        <span role="status">{done ? summary : `${status}…`}</span>
        {!done && <span className="activity-time" aria-live="off">{elapsed(now - start)}</span>}
        <svg className="activity-chevron" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" aria-hidden="true">
          <path d="m3 5 4 4 4-4" strokeWidth="1.5" />
        </svg>
      </button>
      <ol id={listId} hidden={!expanded}>
        {events.map(({ at, stage }, index) => (
          <li key={index} data-stage={stage} aria-current={index === events.length - 1 ? 'step' : undefined}>
            <span>{labels[stage]}</span><span className="activity-time">{elapsed(at - start)}</span>
          </li>
        ))}
      </ol>
    </div>
  )
})
