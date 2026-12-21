import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ChatSummary, Exchange, OllamaConnection, ReplyStatistics } from '../bridge/chat'
import { useReplyStatistics } from '../chat/session/useReplyStatistics'

export type CodingChat = {
  id: string
  projectId: string | null
  saved?: { exchanges: Exchange[]; model: string } & (
    { connection: 'chatgpt'; accountKey: string } | { connection: OllamaConnection | 'openai-api'; accountKey?: never }
  )
}

export type CodingStatus = {
  projectId: string | null
  busy: boolean
  draft: string
  temporary: string
}

function blank(projectId: string | null): CodingChat {
  return { id: crypto.randomUUID(), projectId }
}

export function useCodingHistory(active: boolean, movedChat?: ChatSummary) {
  const [current, setCurrent] = useState(() => blank(null))
  const [retained, setRetained] = useState<Record<string, CodingStatus>>({})
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [error, setError] = useState('')
  const [opening, setOpening] = useState('')
  const [updating, setUpdating] = useState('')
  const [revision, refresh] = useState(0)
  const statistics = useReplyStatistics()
  const navigation = useRef(0)
  const changes = useRef(new Set<string>())

  useLayoutEffect(() => {
    if (!active) {
      navigation.current++
      setOpening('')
    }
  }, [active])

  useEffect(() => {
    if (!active) return
    const changed = new Set<string>()
    changes.current = changed
    let cancelled = false
    setError('')
    window.desktopChats.list('coding').catch(() => ({ error: 'Could not load Coding chats.' })).then(result => {
      if (cancelled) return
      if ('error' in result) return setError(result.error)
      setChats(previous => [
        ...previous.filter(chat => changed.has(chat.id)),
        ...result.chats.filter(chat => !changed.has(chat.id)),
      ])
    })
    return () => { cancelled = true }
  }, [active, revision])

  const updateStatus = useCallback((id: string, status: CodingStatus | null) => {
    setRetained(previous => {
      if (status) return { ...previous, [id]: status }
      if (!previous[id]) return previous
      const next = { ...previous }
      delete next[id]
      return next
    })
  }, [])

  function saved(chat: ChatSummary, turnId: string, measurements?: ReplyStatistics) {
    statistics.remember(chat.id, turnId, measurements)
    changes.current.add(chat.id)
    setChats(previous => [
      { ...previous.find(item => item.id === chat.id), ...chat },
      ...previous.filter(item => item.id !== chat.id),
    ])
  }

  function select(chat: CodingChat) {
    navigation.current++
    setError('')
    setOpening('')
    setCurrent(chat)
  }

  async function open(chat: ChatSummary) {
    if (chat.id === current.id) return select(current)
    if (retained[chat.id]) {
      select({ id: chat.id, projectId: chat.projectId ?? null })
      return
    }
    const request = ++navigation.current
    setOpening(chat.id)
    setError('')
    const result = await window.desktopChats.load(chat.id, 'coding')
      .catch(() => ({ error: 'Could not open the Coding chat.' }))
    if (request !== navigation.current) return
    setOpening('')
    if ('error' in result) return setError(result.error)
    const { exchanges, model, accountKey, projectId } = result
    let binding
    if (result.connection === 'chatgpt' && result.mode === 'codex' && accountKey && !result.localOnly) {
      binding = { connection: result.connection, accountKey }
    } else if (result.connection === 'openai-api' && result.provider === 'openai' &&
        result.mode === 'codex' && result.localOnly === false && !accountKey) {
      binding = { connection: result.connection }
    } else if ((result.connection === 'ollama' || result.connection === 'ollama-uncensored') &&
        result.provider === 'ollama' && result.mode === 'chat' && !accountKey &&
        result.localOnly === (result.connection === 'ollama-uncensored')) {
      binding = { connection: result.connection }
    }
    if (!projectId || projectId !== chat.projectId || !model || !binding || !exchanges?.length ||
        exchanges.some(turn => turn.model !== model || turn.connection !== result.connection ||
          !turn.question.trim() || !turn.reply.trim() || turn.attachments?.length)) {
      return setError('Could not verify this Coding conversation. Refresh the list and try again.')
    }
    setCurrent({ id: chat.id, projectId, saved: { exchanges: statistics.restore(chat.id, exchanges), model, ...binding } })
  }

  useEffect(() => {
    if (movedChat) void open(movedChat)
  }, [movedChat])

  async function toggleArchive(chat: ChatSummary) {
    if (updating || retained[chat.id]?.busy) return
    setUpdating(chat.id)
    const result = await window.desktopChats.update(chat.id, { archived: !chat.archived }, 'coding')
      .catch(() => ({ error: 'Could not update the Coding chat.' }))
    setUpdating('')
    if ('error' in result) return setError(result.error)
    changes.current.add(chat.id)
    setChats(previous => previous.map(item => item.id === chat.id ? result : item))
    setError('')
  }

  async function archiveProject(projectId: string) {
    if (updating || Object.values(retained).some(chat => chat.projectId === projectId && chat.busy)) {
      throw new Error('Wait for active replies and chat updates to finish.')
    }
    const result = await window.codingRepository.archiveChats(projectId)
      .catch(() => ({ error: 'Could not archive chats. Try again.' }))
    if ('error' in result) throw new Error(result.error)
    const archived = new Set(result.archivedIds)
    for (const id of archived) changes.current.add(id)
    setChats(previous => previous.map(chat => chat.projectId === projectId && archived.has(chat.id)
      ? { ...chat, archived: true } : chat))
    refresh(value => value + 1)
    return archived.size
  }

  function start(projectId: string | null) {
    const status = retained[current.id]
    if (status?.draft) {
      if (!window.confirm('Discard your Coding draft and start a new chat?')) return
      updateStatus(current.id, null)
    }
    select(blank(projectId))
  }

  const savedIds = new Set(chats.map(chat => chat.id))
  const drafts: ChatSummary[] = []
  const pending: ChatSummary[] = []
  for (const [id, status] of Object.entries(retained)) {
    const item = { id, projectId: status.projectId }
    if (status.draft) drafts.push({ ...item, title: 'Draft · ' + status.draft })
    if (status.temporary && !savedIds.has(id)) pending.push({ ...item, title: status.temporary })
  }

  return {
    summary: chats.find(chat => chat.id === current.id),
    current, retained, updateStatus, saved, start, open, toggleArchive, archiveProject, updating, opening, error,
    chats: [...pending, ...chats], drafts, retry: () => refresh(value => value + 1),
    selectProject: (projectId: string | null) => select({ ...current, projectId }),
  }
}
