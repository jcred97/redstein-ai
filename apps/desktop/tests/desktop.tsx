import { act, render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { App } from '../src/app/App'
import type { ChatBridge, ChatSummary, Exchange, ReplyStatus } from '../src/bridge/chat'

type Turn = Exchange & { model: string }
type Chat = ChatSummary & { exchanges: Turn[]; accountKey?: string | null; inheritedThrough?: string }
type UpdateListener = Parameters<Window['onRedsteinUpdate']>[0]
type Result = Awaited<ReturnType<Window['askRedstein'] | Window['askLlama']>>
type Request = {
  id: string
  chatId: string
  question: string
  model: string
  effort?: string
  resolve: (result: Result) => void
}

export function simulateKeyChange() {
  type Listener = Parameters<Window['onOpenAIKeyChanging']>[0]
  const listeners = new Set<Listener>()
  vi.stubGlobal('onOpenAIKeyChanging', (listener: Listener) => {
    listeners.add(listener)
    return () => listeners.delete(listener)
  })
  return (operation: 'disconnect' | 'replace') => act(async () => {
    for (const listener of listeners) listener(operation)
  })
}

export function setupDesktop() {
  const locks = new Set<string>()
  const chats = new Map<string, Chat>()
  const codingChats = new Map<string, Chat>()
  const history = (workspace?: string) => workspace === 'coding' ? codingChats : chats
  const projects = new Map<string, string>()
  const codingProjects = new Map<string, string>()
  const folders = new Map<string, string[]>()
  const organization = new Map<string, { pinned?: boolean; section?: string | null; logo?: string | null }>()
  const repository = {
    chooseNew: vi.fn<Window['codingRepository']['chooseNew']>().mockResolvedValue({ cancelled: true }),
    discardNew: vi.fn<Window['codingRepository']['discardNew']>().mockResolvedValue({ discarded: true }),
    create: vi.fn<Window['codingRepository']['create']>(async (_draftId, name, paths, logo) => {
      const id = crypto.randomUUID()
      codingProjects.set(id, name)
      folders.set(id, [...paths])
      organization.set(id, { logo })
      return { id, name, logo }
    }),
    sources: vi.fn<Window['codingRepository']['sources']>(async id =>
      codingProjects.has(id) ? { paths: [...(folders.get(id) ?? [])] } : { error: 'Missing project' }),
    list: vi.fn<Window['codingRepository']['list']>().mockResolvedValue({ entries: [] }),
    access: vi.fn<Window['codingRepository']['access']>().mockResolvedValue({
      identity: 'test-id', label: 'Test account', trusted: [],
    }),
    trust: vi.fn<Window['codingRepository']['trust']>().mockResolvedValue({ trust: null }),
    revokeTrust: vi.fn<Window['codingRepository']['revokeTrust']>().mockResolvedValue({ trust: null }),
    explore: vi.fn<Window['codingRepository']['explore']>().mockResolvedValue({
      files: [], folders: 1, skipped: 0, limited: false, jsonLimit: 47884,
    }),
    cancelExplore: vi.fn<Window['codingRepository']['cancelExplore']>().mockResolvedValue({ cancelled: true }),
    onExploreProgress: vi.fn<Window['codingRepository']['onExploreProgress']>(() => () => {}),
    preview: vi.fn<Window['codingRepository']['preview']>().mockResolvedValue({ text: '' }),
    organize: vi.fn<Window['codingRepository']['organize']>(async (id, change) => {
      const name = codingProjects.get(id)
      if (!name) return { error: 'Missing project' }
      const settings = { ...organization.get(id), ...change }
      organization.set(id, settings)
      return { id, name, ...settings }
    }),
    archiveChats: vi.fn<Window['codingRepository']['archiveChats']>(async id => {
      const archivedIds: string[] = []
      for (const chat of codingChats.values()) {
        if (chat.projectId !== id || chat.archived) continue
        chat.archived = true
        archivedIds.push(chat.id)
      }
      return { archivedIds }
    }),
    read: vi.fn<Window['codingRepository']['read']>(async id => {
      const name = codingProjects.get(id)
      return name ? { id, name, logo: organization.get(id)?.logo, paths: [...(folders.get(id) ?? [])] } : { error: 'Missing project' }
    }),
    choose: vi.fn<Window['codingRepository']['choose']>().mockResolvedValue({ cancelled: true }),
    save: vi.fn<Window['codingRepository']['save']>(async (id, name, paths, logo) => {
      if (!codingProjects.has(id)) return { error: 'Missing project' }
      codingProjects.set(id, name)
      folders.set(id, [...paths])
      if (logo !== undefined) organization.set(id, { ...organization.get(id), logo })
      return { id, name, paths, logo: organization.get(id)?.logo }
    }),
    discard: vi.fn<Window['codingRepository']['discard']>().mockResolvedValue({ discarded: true }),
    remove: vi.fn<Window['codingRepository']['remove']>(async id => {
      if (!codingProjects.delete(id)) return { error: 'Missing project' }
      folders.delete(id)
      return { deleted: true }
    }),
  }
  vi.stubGlobal('codingRepository', repository)
  const listeners = new Set<UpdateListener>()
  const requests: Request[] = []
  const planRequests: { id: string; resolve: (result: Result) => void }[] = []
  const askChatGPT = vi.fn<Window['askChatGPT']>(id =>
    new Promise<Result>(resolve => planRequests.push({ id, resolve })))
  const levels = ['low', 'medium', 'high', 'xhigh', 'max']
  const bridge = {
    openChatSource: vi.fn<Window['openChatSource']>().mockResolvedValue(true),
    desktopChats: {
      canvasDocuments: vi.fn<Window['desktopChats']['canvasDocuments']>().mockResolvedValue({ documents: [] }),
      createCanvasDocument: vi.fn<Window['desktopChats']['createCanvasDocument']>(),
      canvasDocument: vi.fn<Window['desktopChats']['canvasDocument']>(),
      saveCanvasDocument: vi.fn<Window['desktopChats']['saveCanvasDocument']>(),
      deleteCanvasDocument: vi.fn<Window['desktopChats']['deleteCanvasDocument']>(),
      documents: vi.fn<Window['desktopChats']['documents']>().mockResolvedValue({ documents: [] }),
      createDocument: vi.fn<Window['desktopChats']['createDocument']>(),
      document: vi.fn<Window['desktopChats']['document']>(),
      saveDocument: vi.fn<Window['desktopChats']['saveDocument']>(),
      deleteDocument: vi.fn<Window['desktopChats']['deleteDocument']>(),
      projectContext: vi.fn<Window['desktopChats']['projectContext']>().mockResolvedValue({ instructions: '', files: [] }),
      saveInstructions: vi.fn<Window['desktopChats']['saveInstructions']>(),
      addProjectFiles: vi.fn<Window['desktopChats']['addProjectFiles']>(),
      projectFile: vi.fn<Window['desktopChats']['projectFile']>(),
      removeProjectFile: vi.fn<Window['desktopChats']['removeProjectFile']>(),
      projects: vi.fn<Window['desktopChats']['projects']>(async workspace => ({
        projects: Array.from(workspace === 'coding' ? codingProjects : projects,
          ([id, name]) => ({ id, name, ...(workspace === 'coding' && organization.get(id)) })),
      })),
      createProject: vi.fn<Window['desktopChats']['createProject']>(async (name, workspace, logo) => {
        const id = crypto.randomUUID()
        const destination = workspace === 'coding' ? codingProjects : projects
        destination.set(id, name)
        if (logo) {
          organization.set(id, { logo })
          return { id, name, logo }
        }
        return { id, name }
      }),
      renameProject: vi.fn<Window['desktopChats']['renameProject']>(async (id, name, workspace) => {
        const destination = workspace === 'coding' ? codingProjects : projects
        if (!destination.has(id)) return { error: 'Missing project' }
        destination.set(id, name)
        return { id, name }
      }),
      deleteProject: vi.fn<Window['desktopChats']['deleteProject']>(async id => {
        for (const chat of chats.values()) if (chat.projectId === id) delete chat.projectId
        return { deleted: projects.delete(id) }
      }),
      image: vi.fn<Window['desktopChats']['image']>().mockResolvedValue({ error: 'Image missing' }),
      branch: vi.fn<Window['desktopChats']['branch']>(async (chatId, turnId, question, model) => {
        const source = chats.get(chatId)
        const index = source?.exchanges.findIndex(turn => turn.id === turnId) ?? -1
        if (!source || index < 0) return { error: 'Message missing' }
        const branch = {
          id: 'branch-1', title: 'Branch · ' + question, projectId: source.projectId,
          exchanges: [...source.exchanges.slice(0, index), { id: 'new-turn', question, reply: '', model }],
        }
        chats.set(branch.id, structuredClone(branch))
        return branch
      }),
      list: vi.fn<Window['desktopChats']['list']>(async workspace => ({
        chats: Array.from(history(workspace).values(), ({ exchanges, accountKey, ...summary }) => summary),
      })),
      moveToCoding: vi.fn<Window['desktopChats']['moveToCoding']>(async (id, projectId) => {
        const chat = chats.get(id)
        if (!chat || chat.mode !== 'codex' || !codingProjects.has(projectId)) return { error: 'Cannot move chat' }
        chats.delete(id)
        chat.projectId = projectId
        codingChats.set(id, chat)
        const { exchanges, accountKey, ...summary } = chat
        return summary
      }),
      update: vi.fn<Window['desktopChats']['update']>(async (id, changes, workspace) => {
        const chat = history(workspace).get(id)
        if (!chat) return { error: 'Chat missing' }
        if (workspace === 'coding' && 'projectId' in changes && (!changes.projectId || !codingProjects.has(changes.projectId))) {
          return { error: 'Missing Coding project' }
        }
        Object.assign(chat, changes)
        const { exchanges, accountKey, ...summary } = chat
        return summary
      }),
      lockLocal: vi.fn<Window['desktopChats']['lockLocal']>(async (id, _previousTurnId, scope) => {
        locks.add(id)
        const chat = history(scope?.workspace).get(id)
        if (chat) chat.localOnly = true
        return { localOnly: true }
      }),
      load: vi.fn<Window['desktopChats']['load']>(async (id, workspace) => {
        const chat = history(workspace).get(id)
        if (!chat) return { error: 'Chat missing' }
        const { provider, connection, mode, exchanges, accountKey } = chat
        return { provider, connection, mode, accountKey, projectId: chat.projectId ?? undefined,
          model: chat.model ?? exchanges.at(-1)?.model, inheritedThrough: chat.inheritedThrough,
          localOnly: !!chat.localOnly, exchanges: structuredClone(exchanges) }
      }),
      bindChatGPT: vi.fn<Window['desktopChats']['bindChatGPT']>(async (id, accountKey, previousTurnId) => {
        const chat = chats.get(id)
        if (chat?.connection !== 'chatgpt' || chat.accountKey || chat.exchanges.at(-1)?.id !== previousTurnId) {
          return { error: 'Cannot bind this chat' }
        }
        chat.accountKey = accountKey
        return { accountKey }
      }),
      save: vi.fn<Window['desktopChats']['save']>(async (chatId, id, question, reply, model = '', files, projectId, options) => {
        const chat: Chat = history(options?.workspace).get(chatId) ?? {
          id: chatId, title: question, projectId, exchanges: [], accountKey: options?.accountKey,
          connection: options?.connection ?? 'openai-api', mode: options?.mode ?? 'chat',
        }
        chat.connection = options?.connection ?? 'openai-api'
        chat.provider = chat.connection.startsWith('llama-cpp') ? 'llama.cpp' : 'openai'
        if (chat.provider === 'llama.cpp') chat.model = model
        chat.accountKey ??= options?.accountKey
        if (locks.has(chatId)) chat.localOnly = true
        const turn = chat.exchanges.find(item => item.id === id)
        const planFiles = options?.connection === 'chatgpt'
          ? askChatGPT.mock.calls.find(([requestId]) => requestId === id)?.[1].chatGPTImages
          : undefined
        const attachments = (files ?? planFiles)?.map(({ name, mime, size }) => ({ name, mime, size })) ?? turn?.attachments
        if (turn) turn.reply = reply
        else chat.exchanges.push({ id, question, reply, model, connection: chat.connection, attachments,
          ...(options?.replyImage && { replyImage: true }), effort: options?.effort })
        history(options?.workspace).set(chatId, chat)
        return {
          title: chat.title, needs_title: false, attachments, projectId: chat.projectId ?? undefined,
          connection: chat.connection, provider: chat.provider, mode: chat.mode,
          localOnly: chat.localOnly,
        }
      }),
      delete: vi.fn<Window['desktopChats']['delete']>(async (id, workspace) => ({ deleted: history(workspace).delete(id) })),
      generateTitle: vi.fn<Window['desktopChats']['generateTitle']>(),
    },
    listOpenAIModels: vi.fn<Window['listOpenAIModels']>(async () => ({
      models: ['gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6-luna'],
      reasoning_efforts: {
        'gpt-6.2-sol': levels,
        'gpt-6.2-astra': levels,
        'gpt-6-luna': ['none', ...levels],
      },
    })),
    onRedsteinUpdate: (listener: UpdateListener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    generateOpenAIImage: vi.fn<Window['generateOpenAIImage']>(),
    previewLocalSheet: vi.fn<Window['previewLocalSheet']>(),
    askLlama: vi.fn<Window['askLlama']>(id =>
      new Promise<Result>(resolve => planRequests.push({ id, resolve }))),
    askChatGPT,
    askRedstein: vi.fn<Window['askRedstein']>((question, chatId, id, model, effort) =>
      new Promise<Result>(resolve => requests.push({ id, chatId, question, model, effort, resolve }))),
    stopRedstein: vi.fn(async (id: string) => {
      requests.find(request => request.id === id)?.resolve({ error: 'Reply stopped.' })
    }),
  } satisfies ChatBridge & Pick<Window, 'listOpenAIModels'>
  for (const [name, value] of Object.entries(bridge)) vi.stubGlobal(name, value)
  if (!window.openAISettings) vi.stubGlobal('openAISettings', { status: async () => ({ suffix: '1234' }) })
  if (!window.detectCodexCli) vi.stubGlobal('detectCodexCli', async () => ({ status: 'missing' }))
  localStorage.setItem('openai.chatModel', 'gpt-6.2-sol')
  let view = render(<App />)
  return {
    user: userEvent.setup(), bridge, requests, chats, codingChats, projects, codingProjects, planRequests, repository,
    emitUpdate(id: string, delta: string) {
      for (const listener of listeners) listener(id, { delta })
    },
    emitPlan(index: number, delta: string) {
      for (const listener of listeners) listener(planRequests[index].id, { delta })
    },
    emit(index: number, delta: string) {
      for (const listener of listeners) listener(requests[index].id, { delta })
    },
    emitStatus(request: number | string, status: ReplyStatus) {
      const id = typeof request === 'number' ? requests[request].id : request
      for (const listener of listeners) listener(id, { status })
    },
    finish(index: number, reply: string) { requests[index].resolve({ reply }) },
    fail(index: number, error: string) { requests[index].resolve({ error }) },
    remount() {
      view.unmount()
      view = render(<App />)
    },
  }
}
