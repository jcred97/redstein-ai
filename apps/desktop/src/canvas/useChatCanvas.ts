import { pixelArt } from '../shared/pixelArt'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { CanvasSeed } from './canvasTypes'
import type { Exchange } from '../bridge/chat'

type Panel = {
  visible: boolean
  dirty: boolean
  seed?: CanvasSeed
  onDirtyChange: (dirty: boolean) => void
}

export function useChatCanvas() {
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

  function show(id: string, seed?: CanvasSeed) {
    setPanels(previous => {
      const panel = previous[id]
      if (seed && panel?.dirty) return previous
      const next: Panel = panel ?? {
        visible: false, dirty: false, onDirtyChange: dirty => update(id, { dirty }),
      }
      return {
        ...previous,
        [id]: seed ? { ...next, visible: true, dirty: !seed.pixels && !seed.imageTurn, seed } : { ...next, visible: !next.visible },
      }
    })
  }

  function open(id: string, reply?: Exchange) {
    show(id, reply ? {
      key: crypto.randomUUID(),
      title: Array.from(reply.question.split('\n')[0].trim()).slice(0, 100).join('') || 'Untitled',
      content: reply.reply,
      pixels: pixelArt(reply.reply),
      imageTurn: reply.replyImage ? reply.id : undefined,
    } : undefined)
  }

  function openDocument(id: string, markdown: string) {
    if (!markdown.trim()) return
    const heading = /^\s*#[ \t]+([^\r\n]+)\r?\n(?:[ \t]*\r?\n)*/.exec(markdown)
    const seed = { key: crypto.randomUUID(), title: 'Untitled', content: markdown }
    if (heading && heading[1].trim() && markdown.slice(heading[0].length).trim()) {
      seed.title = Array.from(heading[1].trim()).slice(0, 100).join('')
      seed.content = markdown.slice(heading[0].length)
    }
    show(id, { ...seed, pixels: pixelArt(markdown) })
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

  return { panels, open, openDocument, close, insert, insertText }
}
