import { type CSSProperties, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ChatSummary } from '../../bridge/chat'

const rowHeight = 40
const padding = 3
const buffer = 4

function rowRange(top: number, height: number) {
  return {
    start: Math.max(0, Math.floor((top - padding) / rowHeight) - buffer),
    end: Math.ceil((top + height - padding) / rowHeight) + buffer,
  }
}

function rowIndices(start: number, end: number, count: number, focused: number) {
  const rows = new Set<number>()
  for (let i = start; i < Math.min(end, count); i++) rows.add(i)

  // After a scroll jump, Tab and Shift+Tab still need the focused chat's neighbors.
  if (focused >= 0) {
    for (let i = Math.max(0, focused - 1); i <= Math.min(count - 1, focused + 1); i++) rows.add(i)
  }
  return [...rows].sort((a, b) => a - b)
}

export function useHistoryWindow(chats: ChatSummary[], sidebar: boolean, filter: string, query: string) {
  const list = useRef<HTMLUListElement>(null)
  const savedTop = useRef(0)
  const [range, setRange] = useState(() => rowRange(0, 0))
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const focused = useMemo(() => focusedId === null ? -1 : chats.findIndex(chat => chat.id === focusedId),
    [chats, focusedId])
  const height = chats.length * rowHeight

  function resetScroll() {
    savedTop.current = 0
    if (list.current) {
      list.current.scrollTop = 0
      setRange(rowRange(0, list.current.clientHeight))
    }
  }

  useLayoutEffect(resetScroll, [filter, query])

  useLayoutEffect(() => {
    const element = list.current
    if (!element) {
      setFocusedId(null)
      return
    }

    const measure = () => {
      const viewport = element.clientHeight
      if (!viewport) return
      const maxTop = Math.max(0, height + 2 * padding - viewport)
      const top = Math.min(element.scrollTop, maxTop)
      if (element.scrollTop !== top) element.scrollTop = top
      savedTop.current = top
      const next = rowRange(top, viewport)
      setRange(previous => previous.start === next.start && previous.end === next.end ? previous : next)
    }

    element.scrollTop = savedTop.current
    measure()
    element.addEventListener('scroll', measure)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure)
    observer?.observe(element)
    return () => {
      element.removeEventListener('scroll', measure)
      observer?.disconnect()
    }
  }, [sidebar, height])

  const style = {
    '--history-height': height + 'px',
    '--row-height': rowHeight + 'px',
    '--list-padding': padding + 'px',
  } as CSSProperties
  const indices = sidebar ? rowIndices(range.start, range.end, chats.length, focused) : []
  const items = indices.map(index => ({ chat: chats[index], index, top: padding + index * rowHeight }))
  return { list, style, items, setFocusedId, resetScroll }
}
