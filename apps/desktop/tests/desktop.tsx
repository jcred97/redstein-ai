import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { vi } from 'vitest'
import { App } from '../src/app/App'
import type { ChatBridge, ChatSummary, Exchange, ReplyStatus } from '../src/bridge/chat'

type Turn = Exchange & { model: string }
type Chat = ChatSummary & { exchanges: Turn[]; accountKey?: string | null }
type UpdateListener = Parameters<Window['onRedsteinUpdate']>[0]
type Result = Awaited<ReturnType<Window['askRedstein'] | Window['askOllama']>>
type Request = {
  id: string
  chatId: string
  question: string
  model: string
  effort?: string
  resolve: (result: Result) => void
}

export function setupDesktop() {
  const locks = new Set<string>()
  const chats = new Map<string, Chat>()
  const codingChats = new Map<string, Chat>()
  const history = (workspace?: string) => workspace === 'coding' ? codingChats : chats
  const projects = new Map<string, string>()
  const codingProjects = new Map<string, string>()
  const listeners = new Set<UpdateListener>()
  const requests: Request[] = []
  const planRequests: { id: string; resolve: (result: Result) => void }[] = []
  const levels = ['low', 'medium', 'high', 'xhigh', 'max']
  const bridge = {
    openChatSource: vi.fn<Window['openChatSource']>().mockResolvedValue(true),
    desktopChats: {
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
        projects: Array.from(workspace === 'coding' ? codingProjects : projects, ([id, name]) => ({ id, name })),
      })),
      createProject: vi.fn<Window['desktopChats']['createProject']>(async (name, workspace) => {
        const id = crypto.randomUUID()
        const destination = workspace === 'coding' ? codingProjects : projects
        destination.set(id, name)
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
        Object.assign(chat, changes)
        return { ...chat }
      }),
      lockLocal: vi.fn<Window['desktopChats']['lockLocal']>(async id => {
        locks.add(id)
        const chat = chats.get(id)
        if (chat) chat.localOnly = true
        return { localOnly: true }
      }),
      load: vi.fn<Window['desktopChats']['load']>(async (id, workspace) => {
        const chat = history(workspace).get(id)
        if (!chat) return { error: 'Chat missing' }
        const { provider, connection, mode, exchanges, accountKey } = chat
        return { provider, connection, mode, accountKey, projectId: chat.projectId ?? undefined, model: exchanges.at(-1)?.model, localOnly: !!chat.localOnly, exchanges: structuredClone(exchanges) }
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
          provider: options?.connection.startsWith('ollama') ? 'ollama' : 'openai',
          connection: options?.connection ?? 'openai-api', mode: options?.mode ?? 'chat',
        }
        chat.connection = options?.connection ?? 'openai-api'
        chat.provider = chat.connection.startsWith('ollama') ? 'ollama' : 'openai'
        chat.accountKey ??= options?.accountKey
        if (locks.has(chatId)) chat.localOnly = true
        const turn = chat.exchanges.find(item => item.id === id)
        const attachments = files?.map(({ name, mime, size }) => ({ name, mime, size })) ?? turn?.attachments
        if (turn) turn.reply = reply
        else chat.exchanges.push({ id, question, reply, model, connection: chat.connection, attachments, effort: options?.effort })
        history(options?.workspace).set(chatId, chat)
        return {
          title: chat.title, needs_title: false, attachments, projectId: chat.projectId ?? undefined,
          connection: chat.connection, provider: chat.provider, mode: chat.mode,
        }
      }),
      delete: vi.fn(async (id: string) => ({ deleted: chats.delete(id) })),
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
    askOllama: vi.fn<Window['askOllama']>(id =>
      new Promise<Result>(resolve => planRequests.push({ id, resolve }))),
    askChatGPT: vi.fn<Window['askChatGPT']>(id =>
      new Promise<Result>(resolve => planRequests.push({ id, resolve }))),
    askRedstein: vi.fn<Window['askRedstein']>((question, chatId, id, model, effort) =>
      new Promise<Result>(resolve => requests.push({ id, chatId, question, model, effort, resolve }))),
    stopRedstein: vi.fn(async (id: string) => {
      requests.find(request => request.id === id)?.resolve({ error: 'Reply stopped.' })
    }),
  } satisfies ChatBridge & Pick<Window, 'listOpenAIModels'>
  for (const [name, value] of Object.entries(bridge)) vi.stubGlobal(name, value)
  if (!window.detectCodexCli) vi.stubGlobal('detectCodexCli', async () => ({ status: 'missing' }))
  localStorage.setItem('openai.chatModel', 'gpt-6.2-sol')
  let view = render(<App />)
  return {
    user: userEvent.setup(), bridge, requests, chats, codingChats, projects, codingProjects, planRequests,
    emitUpdate(id: string, delta: string) {
      for (const listener of listeners) listener(id, { delta })
    },
    emitPlan(index: number, delta: string) {
      for (const listener of listeners) listener(planRequests[index].id, { delta })
    },
    emit(index: number, delta: string) {
      for (const listener of listeners) listener(requests[index].id, { delta })
    },
    emitStatus(index: number, status: ReplyStatus) {
      for (const listener of listeners) listener(requests[index].id, { status })
    },
    finish(index: number, reply: string) { requests[index].resolve({ reply }) },
    fail(index: number, error: string) { requests[index].resolve({ error }) },
    remount() {
      view.unmount()
      view = render(<App />)
    },
  }
}
