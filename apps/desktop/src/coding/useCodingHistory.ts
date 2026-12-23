import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ChatChanges, ChatSummary, Exchange, LocalConnection, ReplyStatistics } from '../bridge/chat'
import { isLlama, isLocal, isUncensored } from '../chat/models/localConnections'
import { verifyLlamaChat } from '../chat/history/verifyLlamaChat'
import { useReplyStatistics } from '../chat/session/useReplyStatistics'
import { useCodingDraftFiles } from './useCodingDraftFiles'

export type CodingChat = {
  id: string
  projectId: string | null
  saved?: { exchanges: Exchange[]; model: string } & (
    { connection: 'chatgpt'; accountKey: string } | { connection: LocalConnection | 'openai-api'; accountKey?: never }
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
  const draftFiles = useCodingDraftFiles()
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
    if (updating === chat.id) return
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
    } else if (isLocal(result.connection) && result.mode === 'chat' && !accountKey &&
        result.provider === (isLlama(result.connection) ? 'llama.cpp' : 'ollama') &&
        result.localOnly === isUncensored(result.connection)) {
      binding = { connection: result.connection }
    }
    const llama = isLlama(chat.connection) || chat.provider === 'llama.cpp' || isLlama(result.connection) ||
      result.inheritedThrough !== undefined || result.provider === 'llama.cpp'
    const valid = llama ? verifyLlamaChat(result, chat, 'coding')
      : exchanges?.at(-1)?.model === model && exchanges.every(turn => turn.model?.trim() &&
        turn.connection === result.connection && turn.question.trim() && turn.reply.trim() && !turn.attachments?.length)
    if (!projectId || projectId !== chat.projectId || !model || !binding || !valid) {
      return setError('Could not verify this Coding conversation. Refresh the list and try again.')
    }
    setCurrent({ id: chat.id, projectId, saved: { exchanges: statistics.restore(chat.id, exchanges), model, ...binding } })
  }

  useEffect(() => {
    if (movedChat) void open(movedChat)
  }, [movedChat])

  function beginChange(chat: ChatSummary) {
    if (!savedIds.has(chat.id)) {
      setError('Wait for the chat to be saved.')
      return false
    }
    if (updating || retained[chat.id]?.busy) {
      setError('Wait for the reply or chat update to finish.')
      return false
    }
    if (opening === chat.id) {
      navigation.current++
      setOpening('')
    }
    setError('')
    setUpdating(chat.id)
    return true
  }

  async function updateChat(chat: ChatSummary, patch: ChatChanges) {
    if (!beginChange(chat)) return false
    const result = await window.desktopChats.update(chat.id, patch, 'coding')
      .catch(() => ({ error: 'Could not update the Coding chat.' }))
    setUpdating('')
    if ('error' in result) {
      setError(result.error)
      return false
    }
    changes.current.add(chat.id)
    setChats(previous => previous.map(item => item.id === chat.id ? result : item))
    if (patch.projectId) {
      const projectId = patch.projectId
      if (projectId !== chat.projectId) draftFiles.clear(chat.id)
      setCurrent(item => item.id === chat.id ? { ...item, projectId } : item)
      setRetained(previous => previous[chat.id]
        ? { ...previous, [chat.id]: { ...previous[chat.id], projectId } }
        : previous)
    }
    return true
  }

  async function deleteChat(chat: ChatSummary) {
    if (retained[chat.id]?.draft) {
      setError('Clear the draft before deleting this chat.')
      return false
    }
    if (!beginChange(chat)) return false
    const result = await window.desktopChats.delete(chat.id, 'coding')
      .catch(() => ({ error: 'Could not delete the Coding chat.' }))
    setUpdating('')
    if ('error' in result || !result.deleted) {
      setError('error' in result ? result.error : 'Could not delete the Coding chat.')
      return false
    }
    changes.current.add(chat.id)
    statistics.remove(chat.id)
    updateStatus(chat.id, null)
    setChats(previous => previous.filter(item => item.id !== chat.id))
    const replacement = blank(chat.projectId ?? null)
    setCurrent(item => item.id === chat.id ? replacement : item)
    return true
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
      draftFiles.clear(current.id)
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
    current, retained, draftFiles, updateStatus, saved, start, open, archiveProject, updating, opening, error, savedIds,
    openContinuation(chat: ChatSummary) {
      changes.current.add(chat.id)
      setChats(previous => [chat, ...previous.filter(item => item.id !== chat.id)])
      void open(chat)
    },
    clearError: () => setError(''),
    toggleArchive: (chat: ChatSummary) => updateChat(chat, { archived: !chat.archived }),
    togglePin: (chat: ChatSummary) => updateChat(chat, { pinned: !chat.pinned }),
    rename: (chat: ChatSummary, title: string) => updateChat(chat, { title: title.trim() }),
    move: (chat: ChatSummary, projectId: string) => updateChat(chat, { projectId }),
    deleteChat,
    chats: [...pending, ...chats], drafts, retry: () => refresh(value => value + 1),
    startInNewProject: (projectId: string) => select(blank(projectId)),
    selectProject(projectId: string | null) {
      if (projectId !== current.projectId) draftFiles.clear(current.id)
      select({ ...current, projectId })
    },
  }
}
