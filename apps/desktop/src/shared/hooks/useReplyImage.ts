import { useEffect, useState } from 'react'

export async function readReplyImage(chatId: string, turnId: string) {
  const result = await window.localImages?.read(chatId, turnId)
  if (!result || 'error' in result) throw new Error()
  const bytes = Uint8Array.from(atob(result.image), character => character.charCodeAt(0))
  return new Blob([bytes], { type: 'image/png' })
}

export function useReplyImage(chatId: string, turnId?: string) {
  const [source, setSource] = useState<{ url?: string; error?: string }>({})
  useEffect(() => {
    if (!turnId) return
    let active = true
    let url: string | undefined
    async function load(id: string) {
      try {
        const blob = await readReplyImage(chatId, id)
        if (!active) return
        url = URL.createObjectURL(blob)
        setSource({ url })
      } catch {
        if (active) setSource({ error: 'Could not load the saved image.' })
      }
    }
    void load(turnId)
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [chatId, turnId])
  return source
}
