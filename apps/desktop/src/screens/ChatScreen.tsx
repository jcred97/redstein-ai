import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Attachment } from '../bridge/attachments'
import type { ChatChanges, ChatMetadata, ChatSummary, Exchange } from '../bridge/chat'
import { ImageCanvas } from '../canvas/ImageCanvas'
import { CanvasPanel } from '../canvas/CanvasPanel'
import { useChatCanvas } from '../canvas/useChatCanvas'
import { useChatModel } from '../chat/models/useChatModel'
import { isLlama } from '../chat/models/localConnections'
import { verifyLlamaChat } from '../chat/history/verifyLlamaChat'
import type { ApiChoice } from '../chat/models/useChatBinding'
import { useReplyStatistics } from '../chat/session/useReplyStatistics'
import type { SavedTurn } from '../chat/session/useChatSession'
import { ChatHistory } from '../chat/history/ChatHistory'
import { ChatPanes } from '../chat/history/ChatPanes'
import { ChatActions } from '../chat/history/ChatActions'
import { ExportChatDialog, type ExportTarget } from '../chat/history/ExportChatDialog'
import { MoveToCodingDialog } from '../chat/history/MoveToCodingDialog'
import { RenameChatDialog } from '../chat/history/RenameChatDialog'
import { DeleteChatDialog } from '../chat/history/DeleteChatDialog'
import { ChatSession, type SessionStatus } from '../chat/session/ChatSession'
import './ChatScreen.css'

export function ChatScreen({ active, sidebarOpen, onMovedToCoding }: {
  sidebarOpen: boolean
  onMovedToCoding?: (chat: ChatSummary) => void
  active: boolean
}) {
  const selection = useChatModel(active)
  const canvas = useChatCanvas()

  const [current, setCurrent] = useState<ChatMetadata & { id: string; exchanges: Exchange[]; model?: string }>(
    () => ({ id: crypto.randomUUID(), exchanges: [] })
  )
  const [retained, setRetained] = useState<Record<string, SessionStatus>>({})
  const [historyError, setHistoryError] = useState('')
  const navigation = useRef(0)
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [deleting, setDeleting] = useState(false)
  const [deleteId, setDeleteId] = useState<string | null>(null)
  const [deleteError, setDeleteError] = useState('')
  const [move, setMove] = useState<ChatSummary | null>(null)
  const [rename, setRename] = useState<ChatSummary | null>(null)
  const [exportTarget, setExportTarget] = useState<ExportTarget | null>(null)
  const [renameError, setRenameError] = useState('')
  const [updating, setUpdating] = useState(false)
  const historyRevision = useRef(0)
  const replyStatistics = useReplyStatistics()
  const deletedChats = useRef(new Set<string>())
  const titleRequests = useRef(new Set<string>())

  useLayoutEffect(() => {
    if (!active) {
      navigation.current++
      setExportTarget(null)
      setMove(null)
    }
  }, [active])

  useEffect(() => {
    if (!active) return
    let cancelled = false
    const revision = historyRevision.current
    deletedChats.current.clear()
    async function refreshHistory() {
      try {
        const result = await window.desktopChats.list()
        if (cancelled) return
        if ('error' in result) throw new Error(result.error)
        setChats(current => {
          if (revision === historyRevision.current) return result.chats
          const known = new Set(current.map(chat => chat.id))
          return [...current, ...result.chats.filter(chat => !known.has(chat.id) && !deletedChats.current.has(chat.id))]
        })
      } catch (failure) {
        if (!cancelled) setHistoryError(failure instanceof Error ? failure.message : 'Could not load recent chats.')
      }
    }
    void refreshHistory()
    return () => { cancelled = true }
  }, [active])

  const saveTurn = useCallback(async (turn: SavedTurn) => {
    const revision = historyRevision.current
    const options = {
      connection: turn.connection,
      ...(turn.replyImage && turn.connection === 'openai-api' && { replyImage: true }),
      ...(turn.mode && { mode: turn.mode }),
      ...(turn.effort && { effort: turn.effort }),
      ...(turn.previousTurnId && { previousTurnId: turn.previousTurnId }),
      ...(turn.accountKey && { accountKey: turn.accountKey }),
    }
    const result = await window.desktopChats.save(
      turn.chatId, turn.id, turn.question, turn.reply, turn.model, turn.files, undefined,
      ...(turn.connection !== 'openai-api' || turn.replyImage || turn.effort || turn.previousTurnId || turn.accountKey ? [options] : [])
    )
    if ('error' in result) throw new Error(result.error)
    if (turn.files && result.attachments?.length !== turn.files.length) {
      throw new Error('Attachments were not saved. Restart the local API and try again.')
    }
    replyStatistics.remember(turn.chatId, turn.id, turn.statistics)
    const historyChanged = revision !== historyRevision.current
    historyRevision.current++
    setChats(current => {
      const existing = current.find(chat => chat.id === turn.chatId)
      const summary = {
        ...existing,
        id: turn.chatId,
        connection: turn.connection,
        model: turn.model,
        provider: result.provider,
        localOnly: result.localOnly ?? existing?.localOnly,
        mode: result.mode,
        projectId: existing ? existing.projectId : result.projectId,
        title: historyChanged && existing ? existing.title : result.title,
        updatedAt: result.updatedAt ?? existing?.updatedAt,
      }
      return [summary, ...current.filter(chat => chat.id !== turn.chatId)]
    })
    if (turn.connection === 'openai-api' && turn.completed && !turn.replyImage && result.needs_title && !titleRequests.current.has(turn.chatId)) {
      titleRequests.current.add(turn.chatId)
      void window.desktopChats.generateTitle(turn.chatId, turn.id).then(response => {
        if ('error' in response || !titleRequests.current.has(turn.chatId)) return
        historyRevision.current++
        setChats(current => current.map(chat => chat.id === turn.chatId ? { ...chat, title: response.title } : chat))
      }).catch(() => {}).finally(() => titleRequests.current.delete(turn.chatId))
    }
    return { questionAt: result.questionAt, replyAt: result.replyAt }
  }, [replyStatistics])

  const updateSession = useCallback((id: string, status: SessionStatus | null) => {
    setRetained(previous => {
      if (status) return { ...previous, [id]: status }
      // A new branch reports idle on its first render, before its reply starts.
      if (!previous[id] || previous[id].start) return previous
      const next = { ...previous }
      delete next[id]
      return next
    })
  }, [])

  function openDraft(draftId?: string) {
    navigation.current++
    setHistoryError('')
    setCurrent({ id: draftId ?? crypto.randomUUID(), exchanges: [] })
  }

  function resumeDraft() {
    const draft = Object.keys(retained).find(id =>
      id !== current.id && !retained[id].provisionalTitle)
    openDraft(draft)
  }

  async function openChat(id: string) {
    const revision = ++navigation.current
    setHistoryError('')
    if (id === current.id) return
    if (retained[id] || (canvas.panels[id] && !chats.some(chat => chat.id === id))) {
      setCurrent({ id, exchanges: [] })
      return
    }
    try {
      const result = await window.desktopChats.load(id)
      if (revision !== navigation.current) return
      if ('error' in result) throw new Error(result.error)
      const summary = chats.find(chat => chat.id === id)
      const llama = isLlama(summary?.connection) || summary?.provider === 'llama.cpp' || isLlama(result.connection) ||
        result.provider === 'llama.cpp' || result.inheritedThrough !== undefined || result.exchanges.some(turn => isLlama(turn.connection))
      if (llama && !verifyLlamaChat(result, summary, 'chat')) {
        throw new Error('Could not verify this llama.cpp conversation. Refresh the list and try again.')
      }
      const exchanges = replyStatistics.restore(id, result.exchanges)
      setCurrent({
        id, exchanges, model: result.model, localOnly: result.localOnly, accountKey: result.accountKey,
        connection: result.connection ?? summary?.connection ?? result.exchanges.at(-1)?.connection,
        mode: result.mode ?? summary?.mode,
      })
    } catch (failure) {
      if (revision === navigation.current) {
        setHistoryError(failure instanceof Error ? failure.message : 'Could not open this chat.')
      }
    }
  }

  async function branchChat(turnId: string, question: string, request: ApiChoice, files?: Attachment[]) {
    const { model } = request
    const revision = ++navigation.current
    setHistoryError('')
    const result = await window.desktopChats.branch(current.id, turnId, question, model, ...(files ? [files] : []))
    if ('error' in result) throw new Error(result.error)
    const { id, title, exchanges } = result
    const turn = exchanges.at(-1)
    if (!turn || turn.reply || turn.question !== question || turn.model !== model ||
        (files && turn.attachments?.length !== files.length)) {
      throw new Error('Could not open the new chat.')
    }
    historyRevision.current++
    setChats(previous => [{ id, title, projectId: result.projectId, updatedAt: result.updatedAt }, ...previous.filter(chat => chat.id !== id)])
    updateSession(id, {
      replying: true, saving: false,
      provisionalTitle: exchanges[0].question, start: { exchanges, turn, request },
    })
    if (revision === navigation.current) setCurrent({ id, exchanges })
  }

  async function updateChat(id: string, changes: ChatChanges) {
    if (updating || deleting || retained[id]?.replying || retained[id]?.saving) return false
    setUpdating(true)
    setHistoryError('')
    setRenameError('')
    try {
      const result = await window.desktopChats.update(id, changes)
      if ('error' in result) throw new Error(result.error)
      historyRevision.current++
      if (changes.title !== undefined) {
        titleRequests.current.delete(id)
        setRename(null)
      }
      setChats(previous => previous.map(chat => chat.id === id ? { ...chat, ...changes } : chat))
      return true
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'Could not update this chat.'
      if (changes.title !== undefined) setRenameError(message)
      else setHistoryError(message)
      return false
    } finally {
      setUpdating(false)
    }
  }

  function removeChat(id: string) {
    historyRevision.current++
    canvas.close(id)
    replyStatistics.remove(id)
    deletedChats.current.add(id)
    setChats(current => current.filter(item => item.id !== id))
    updateSession(id, null)
    if (id === current.id) resumeDraft()
  }

  async function deleteChat(id: string) {
    if (deleting || retained[id]?.replying || retained[id]?.saving) return
    setDeleteError('')
    setDeleting(true)
    try {
      const result = await window.desktopChats.delete(id)
      if ('error' in result) throw new Error(result.error)
      if (!result.deleted) throw new Error('Could not delete this chat. Try again.')
      setDeleteId(null)
      removeChat(id)
    } catch (failure) {
      setDeleteError(failure instanceof Error ? failure.message : 'Could not delete this chat.')
    } finally {
      setDeleting(false)
    }
  }

  const busyIds = new Set<string>()
  const protectedIds = new Set<string>()
  const recents = [...chats]
  for (const [id, session] of Object.entries(retained)) {
    if (session.replying) busyIds.add(id)
    if (session.saving) protectedIds.add(id)
    const title = session.provisionalTitle ?? session.draftTitle
    if (title && !chats.some(chat => chat.id === id)) {
      recents.unshift({ id, title })
      protectedIds.add(id)
    }
  }
  for (const [id, panel] of Object.entries(canvas.panels)) {
    if (panel.dirty && !recents.some(chat => chat.id === id)) {
      recents.unshift({ id, title: 'Draft · Canvas' })
      protectedIds.add(id)
    }
  }
  const selected = recents.find(chat => chat.id === current.id)
  const chatToDelete = deleteId && chats.find(chat => chat.id === deleteId)
  const sessionIds = new Set([current.id, ...Object.keys(retained)])
  function canRemove(id: string) {
    if (!canvas.panels[id]?.dirty) return true
    setHistoryError('Save or discard the Canvas edits in this chat first.')
    return false
  }
  function confirmDelete(id: string) {
    if (!canRemove(id)) return
    navigation.current++
    setDeleteId(id)
  }
  function openRename(chat: ChatSummary) {
    navigation.current++
    setRenameError('')
    setRename(chat)
  }
  const actions = {
    onRename: openRename, onUpdate: updateChat, onDelete: confirmDelete,
    onMoveToCoding: (chat: ChatSummary) => {
      if (!canRemove(chat.id)) return
      navigation.current++
      setMove(chat)
    },
    onExport: (chat: ChatSummary) => setExportTarget({ chat }),
  }
  const currentSession = retained[current.id]
  return (
    <ChatPanes active={active} sidebarOpen={sidebarOpen} canvasOpen={!!canvas.panels[current.id]?.visible}
      imageOpen={!!canvas.panels[current.id]?.seed?.pixels || !!canvas.panels[current.id]?.seed?.imageTurn}
      renderHistory={layout => <ChatHistory
        layout={layout} chats={recents} selectedId={selected?.id ?? null}
        busyIds={busyIds} protectedIds={protectedIds} disabled={deleting || updating}
        onNew={openDraft} onOpen={openChat} {...actions} />}>
      {active && move && <MoveToCodingDialog chat={move} protectedChat={!!retained[move.id]}
        onCancel={() => setMove(null)} onMoved={chat => {
          setMove(null)
          removeChat(chat.id)
          onMovedToCoding?.(chat)
        }} />}
      {active && exportTarget && <ExportChatDialog target={exportTarget} onClose={() => setExportTarget(null)} />}
      {active && rename && <RenameChatDialog title={rename.title} busy={updating} error={renameError}
        onCancel={() => setRename(null)} onConfirm={title => void updateChat(rename.id, { title })} />}
      {active && chatToDelete && <DeleteChatDialog title={chatToDelete.title} busy={deleting} error={deleteError}
        onCancel={() => { setDeleteId(null); setDeleteError('') }} onConfirm={() => deleteChat(chatToDelete.id)} />}
      {Array.from(sessionIds, id => {
        const start = retained[id]?.start
        const panel = canvas.panels[id]
        return (
          <ChatSession key={id} chatId={id} active={active && id === current.id}
            selection={selection}
            insertRef={active && id === current.id ? canvas.insert : null}
            canvasOpen={!!panel?.visible}
            canvasDisabled={deleting || updating}
            onCanvas={() => canvas.open(id)}
            onDocument={panel?.dirty ? undefined : markdown => canvas.openDocument(id, markdown)}
            onReplyCanvas={panel?.dirty ? undefined : reply => canvas.open(id, reply)}
            onExportReply={reply => setExportTarget({ reply })}
            start={start} onBranch={branchChat}
            initialLocalOnly={id === current.id && current.localOnly}
            initialAccountKey={id === current.id ? current.accountKey : undefined}
            initialConnection={id === current.id ? current.connection : undefined}
            initialMode={id === current.id ? current.mode : undefined}
            initialModel={id === current.id ? current.model : undefined}
            initialExchanges={start?.exchanges ?? (id === current.id ? current.exchanges : [])} title={selected?.title}
            archived={selected?.archived}
            actions={selected?.id === id && !deleting && !updating && !protectedIds.has(id)
              ? <ChatActions chat={selected} {...actions} /> : null}
            saveTurn={saveTurn}
            updateSession={updateSession} historyError={historyError} />
        )
      })}
      {Object.entries(canvas.panels).map(([id, panel]) => {
        const visible = active && current.id === id && panel.visible
        return (
          <div key={id} id={visible ? 'chat-canvas' : undefined} className="canvas-dock" hidden={!visible}>
            {panel.seed?.pixels || panel.seed?.imageTurn ? (
              <ImageCanvas key={panel.seed.key} chatId={id} imageTurn={panel.seed.imageTurn}
                pixels={panel.seed.pixels} title={panel.seed.title}
                onClose={() => canvas.close(id)} onDirtyChange={panel.onDirtyChange} />
            ) : <CanvasPanel visible={visible} seed={panel.seed}
              onHide={() => canvas.open(id)} onClose={() => canvas.close(id)}
              onDirtyChange={panel.onDirtyChange}
              canInsert={visible && !currentSession?.replying && !currentSession?.saving && !updating && !deleting}
              onInsert={text => canvas.insertText(id, text)} />}
          </div>
        )
      })}
    </ChatPanes>
  )
}
