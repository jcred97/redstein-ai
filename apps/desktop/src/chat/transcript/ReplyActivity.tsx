import { memo, useEffect, useId, useState } from 'react'
import type { ActivityEvent } from '../../bridge/chat'
import { WorkingDots } from '../../shared/ui/WorkingDots'

const labels = {
  started: 'Request started',
  thinking: 'Working',
  compacting: 'Compacting conversation',
  searching: 'Searching the web',
  writing: 'Writing reply',
  received: 'Reply received',
}

function elapsed(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000))
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`
}

export const ReplyActivity = memo(function ReplyActivity({ events }: { events: ActivityEvent[] }) {
  const [expanded, setExpanded] = useState(false)
  const listId = useId()
  const start = events[0].at
  const latest = events[events.length - 1]
  const done = latest.stage === 'received'
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (done) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [done])

  const duration = latest.at - start
  const status = latest.stage === 'started' ? 'Working' : labels[latest.stage]
  return (
    <div className="reply-activity">
      <button type="button" aria-expanded={expanded} aria-controls={listId} onClick={() => setExpanded(!expanded)}>
        {done ? (
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#86cba7" strokeWidth="1.5" aria-hidden="true">
            <circle cx="8" cy="8" r="6.5" />
            <path d="m5 8 2 2 4-4" />
          </svg>
        ) : <WorkingDots />}
        <span role="status">{done ? `Worked for ${duration < 1000 ? '<1s' : elapsed(duration)}` : `${status}…`}</span>
        {!done && <span className="activity-time" aria-live="off">{elapsed(now - start)}</span>}
        <svg className="activity-chevron" width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" aria-hidden="true">
          <path d="m3 5 4 4 4-4" strokeWidth="1.5" />
        </svg>
      </button>
      <ol id={listId} hidden={!expanded}>
        {events.map(({ at, stage }, index) => (
          <li key={index}><span>{labels[stage]}</span><span className="activity-time">{elapsed(at - start)}</span></li>
        ))}
      </ol>
    </div>
  )
})
