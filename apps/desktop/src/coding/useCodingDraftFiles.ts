import { useState } from 'react'

export type DraftFile = { source: string; path: string }
type DraftOwner = { id: string; projectId: string | null }
type Draft = { projectId: string; files: DraftFile[] }
const emptyFiles: DraftFile[] = []

export function useCodingDraftFiles() {
  const [drafts, setDrafts] = useState(new Map<string, Draft>())

  function filesFor(chat: DraftOwner) {
    const draft = drafts.get(chat.id)
    return draft?.projectId === chat.projectId ? draft.files : emptyFiles
  }

  function attach(chat: DraftOwner, source: string, paths: Set<string>) {
    const { id, projectId } = chat
    if (!projectId || !paths.size) return
    setDrafts(current => {
      const draft = current.get(id)
      const files = draft?.projectId === projectId ? draft.files : []
      const additions = new Set(paths)
      for (const file of files) if (file.source === source) additions.delete(file.path)
      const added = Array.from(additions, path => ({ source, path }))
      return new Map(current).set(id, { projectId, files: [...files, ...added] })
    })
  }

  function remove(chat: DraftOwner, file: DraftFile) {
    setDrafts(current => {
      const draft = current.get(chat.id)
      if (!draft || draft.projectId !== chat.projectId) return current
      const files = draft.files.filter(item => item.source !== file.source || item.path !== file.path)
      const next = new Map(current)
      if (files.length) next.set(chat.id, { ...draft, files })
      else next.delete(chat.id)
      return next
    })
  }

  function clear(id: string) {
    setDrafts(current => {
      if (!current.has(id)) return current
      const next = new Map(current)
      next.delete(id)
      return next
    })
  }

  function keepSources(projectId: string, sources: string[]) {
    setDrafts(current => {
      const next = new Map(current)
      for (const [id, draft] of current) {
        if (draft.projectId !== projectId) continue
        const files = draft.files.filter(file => sources.includes(file.source))
        if (files.length) next.set(id, { projectId, files })
        else next.delete(id)
      }
      return next
    })
  }

  return { filesFor, attach, remove, clear, keepSources }
}
