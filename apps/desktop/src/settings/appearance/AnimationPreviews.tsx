import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CHARACTER_DELAY_MS, playComposerTransition } from '../../chatMotion'
import { WorkingDots } from '../../components/chat/WorkingDots'
import './AnimationPreviews.css'

function Preview({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="preview-item">
      <span className="preview-label">{label}</span>
      <div className="preview-stage" aria-hidden="true">{children}</div>
    </div>
  )
}

function ReplySample({ enabled }: { enabled: boolean }) {
  const text = 'Your weekend itinerary is ready. Let’s start with Saturday.'
  const [length, setLength] = useState(enabled ? 0 : text.length)
  useEffect(() => {
    if (!enabled) return
    let shown = 0
    const timer = window.setInterval(() => {
      setLength(++shown)
      if (shown === text.length) window.clearInterval(timer)
    }, CHARACTER_DELAY_MS)
    return () => window.clearInterval(timer)
  }, [enabled])
  return <span className="preview-reply">{text.slice(0, length)}</span>
}

function Samples({ enabled }: { enabled: boolean }) {
  const composer = useRef<HTMLDivElement>(null)
  const transcript = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!enabled) return
    const animation = playComposerTransition(composer.current)
    const timer = window.setTimeout(() => {
      transcript.current?.scrollTo?.({ top: 40, behavior: 'smooth' })
    }, 450)
    return () => {
      animation?.cancel()
      window.clearTimeout(timer)
    }
  }, [enabled])

  return (
    <div className="preview-grid">
      <Preview label="Working indicator">
        <span className="preview-working"><WorkingDots /> Working…</span>
      </Preview>
      <Preview label="Reply typing"><ReplySample enabled={enabled} /></Preview>
      <Preview label="Composer transition">
        <div ref={composer} className="preview-composer">
          Message Redstein… <span>↑</span>
        </div>
      </Preview>
      <Preview label="Recents spinner">
        <div className="preview-recent">Weekend in Cebu <span className="chat-spinner" /></div>
      </Preview>
      <Preview label="Conversation fade">
        <div className="transcript preview-transcript" ref={transcript}>
          Morning walk<br />Visit the old city<br />Lunch by the water<br />Explore the market<br />Sunset at the coast
        </div>
      </Preview>
      <Preview label="Model loading"><span className="model-loading">Loading models…</span></Preview>
    </div>
  )
}

export function AnimationPreviews({ enabled }: { enabled: boolean }) {
  const [run, setRun] = useState(0)
  return (
    <section className="animation-previews" aria-labelledby="previews-title">
      <header>
        <h2 id="previews-title">Live previews</h2>
        <button type="button" disabled={!enabled} onClick={() => setRun(value => value + 1)}>
          <svg aria-hidden="true" viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.5">
            <path d="M2 2v5h5M2 7a6 6 0 1 1 1 4" />
          </svg>
          Replay all
        </button>
      </header>
      <Samples key={enabled ? run : 'static'} enabled={enabled} />
    </section>
  )
}
