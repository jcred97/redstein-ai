import { useCallback, useEffect, useRef, useState } from 'react'
import type { CanvasSeed } from './canvasTypes'
import type { Exchange } from '../hooks/useChatSession'

type Panel = {
  visible: boolean
  dirty: boolean
  seed?: CanvasSeed
  onDirtyChange: (dirty: boolean) => void
}

export function useProjectCanvas() {
  const [panels, setPanels] = useState<Record<string, Panel>>({})
  const insert = useRef<(text: string) => void>(null)
  const unsaved = Object.values(panels).some(panel => panel.dirty)

  useEffect(() => {
    if (!unsaved) return
    function guard(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [unsaved])

  const update = useCallback((id: string, changes: Partial<Panel>) => {
    setPanels(previous => previous[id] ? { ...previous, [id]: { ...previous[id], ...changes } } : previous)
  }, [])

  function open(id: string, reply?: Exchange) {
    const panel = panels[id]
    const seed = reply ? {
      key: crypto.randomUUID(),
      title: Array.from(reply.question.split('\n')[0].trim()).slice(0, 100).join('') || 'Untitled',
      content: reply.reply,
    } : undefined
    if (panel) {
      update(id, seed && !panel.dirty ? { visible: true, seed } : { visible: !panel.visible })
      return
    }
    setPanels(previous => ({
      ...previous,
      [id]: { visible: true, dirty: false, seed, onDirtyChange: dirty => update(id, { dirty }) },
    }))
  }

  function close(id: string) {
    setPanels(previous => {
      const next = { ...previous }
      delete next[id]
      return next
    })
  }

  function insertText(id: string, text: string) {
    insert.current?.(text)
    if (window.matchMedia('(max-width: 979px)').matches) update(id, { visible: false })
  }

  return { panels, open, close, insert, insertText }
}
