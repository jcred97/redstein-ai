import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from 'react'
import type { Exchange } from '../../bridge/chat'
import './ConversationNavigator.css'

type NavigatorProps = {
  exchanges: Exchange[]
  transcript: RefObject<HTMLDivElement | null>
  chatId: string
}

const edgeFade = 24

function currentTurn(log: HTMLDivElement, turns: NodeListOf<HTMLElement>) {
  if (log.scrollTop > 0 && log.scrollHeight - log.scrollTop - log.clientHeight <= 2) return turns.length - 1
  const top = log.getBoundingClientRect().top + edgeFade + 1
  let first = 0
  let last = turns.length - 1
  while (first < last) {
    const middle = Math.ceil((first + last) / 2)
    if (turns[middle].getBoundingClientRect().top <= top) first = middle
    else last = middle - 1
  }
  return first
}

export function ConversationNavigator({ exchanges, transcript, chatId }: NavigatorProps) {
  const markers = useRef<HTMLDivElement>(null)
  const jumpPosition = useRef<number | null>(null)
  const [active, setActive] = useState(0)
  const [preview, setPreview] = useState<number | null>(null)
  const tooltip = useId()
  const count = exchanges.length
  const turn = preview === null ? undefined : exchanges[preview]

  useLayoutEffect(() => {
    setPreview(null)
    jumpPosition.current = null
    const log = transcript.current
    if (!log || !count) return
    const turns = log.querySelectorAll<HTMLElement>(':scope > [data-turn-id]')
    const update = () => {
      if (log.scrollTop === jumpPosition.current) return
      jumpPosition.current = null
      setActive(currentTurn(log, turns))
    }
    update()
    log.addEventListener('scroll', update)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(update)
    observer?.observe(log)
    turns.forEach(element => observer?.observe(element))
    return () => {
      log.removeEventListener('scroll', update)
      observer?.disconnect()
    }
  }, [chatId, count, exchanges.at(-1)?.id, transcript])

  useLayoutEffect(() => {
    const list = markers.current
    const marker = list?.children[active] as HTMLElement | undefined
    if (!list || !marker) return
    const reveal = () => {
      if (marker.offsetTop < list.scrollTop || marker.offsetTop + marker.offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = marker.offsetTop - list.clientHeight / 2
      }
    }
    reveal()
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(reveal)
    observer?.observe(list)
    return () => observer?.disconnect()
  }, [active, count])

  function jump(index: number) {
    const log = transcript.current
    const target = log?.children[index]
    if (!log || !target) return
    const offset = target.getBoundingClientRect().top - log.getBoundingClientRect().top - edgeFade
    log.scrollTop = Math.max(0, log.scrollTop + offset)
    jumpPosition.current = log.scrollTop
    setActive(index)
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key === 'Escape') return setPreview(null)
    const positions: Record<string, number> = {
      ArrowUp: Math.max(0, index - 1), ArrowDown: Math.min(count - 1, index + 1),
      Home: 0, End: count - 1,
    }
    const next = positions[event.key]
    if (next === undefined) return
    event.preventDefault()
    markers.current?.querySelectorAll('button')[next]?.focus()
  }

  if (!count) return null
  return (
    <nav className="conversation-navigator" aria-label="Conversation navigation">
      <div ref={markers} className="turn-markers" onMouseLeave={() => setPreview(null)}>
        {exchanges.map((exchange, index) => (
          <button key={exchange.id} type="button" aria-label={`Jump to turn ${index + 1}`}
            aria-current={index === active ? 'location' : undefined}
            aria-describedby={index === preview ? tooltip : undefined}
            tabIndex={index === active ? 0 : -1}
            onMouseEnter={() => setPreview(index)} onFocus={() => setPreview(index)}
            onBlur={() => setPreview(null)} onKeyDown={event => navigate(event, index)}
            onClick={() => jump(index)} />
        ))}
      </div>
      {turn && (
        <div role="tooltip" id={tooltip}>
          <strong>{turn.question.trim() || turn.attachments?.[0]?.name || 'Attachment'}</strong>
          <span>{turn.reply.trim().slice(0, 500) || (turn.replyImage ? 'Generated image' : 'No reply yet')}</span>
        </div>
      )}
    </nav>
  )
}
