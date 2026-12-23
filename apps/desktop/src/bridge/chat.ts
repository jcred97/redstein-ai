import type { Attachment, AttachmentInfo } from './attachments'
import type { Speed } from './models'
import type { CanvasBridge } from './canvas'
import type { ProjectBridge, ProjectContextBridge, ProjectWorkspace, RepositoryContext } from './projects'

export type ReplyStatus = 'thinking' | 'compacting' | 'searching' | 'finishing' | 'verifying' | 'reading' | 'requesting'
export type ActivityEvent = {
  stage: ReplyStatus | 'started' | 'writing' | 'received' | 'stopped' | 'saving' | 'saved' | 'save-failed' | 'failed'
  at: number
}
export type ReplyUsage = {
  outputTokens?: number
  reportedSpeed?: 'standard' | 'fast' | 'ultrafast'
}

export type OllamaUsage = {
  outputTokens?: number
  generationNs?: number
}

export type ReplyStatistics = {
  firstTokenMs?: number
  totalMs: number
} & (OllamaUsage | (ReplyUsage & { requestedSpeed: Speed }))

export type MessageTimes = { questionAt?: string; replyAt?: string }
export type Exchange = MessageTimes & {
  id: string
  question: string
  reply: string
  connection?: ChatSaveOptions['connection']
  model?: string | null
  effort?: string | null
  attachments?: AttachmentInfo[]
  activity?: ActivityEvent[]
  statistics?: ReplyStatistics
}

export type OllamaConnection = 'ollama' | 'ollama-uncensored'
export type LlamaConnection = 'llama-cpp' | 'llama-cpp-uncensored'
export type LocalConnection = OllamaConnection | LlamaConnection
type CodingScope = { workspace: 'coding'; projectId: string }

export type ChatSaveOptions = {
  workspace?: 'coding'
  mode?: 'codex'
  connection: 'openai-api' | 'chatgpt' | LocalConnection
  effort?: string
  accountKey?: string
  previousTurnId?: string
}
export type ChatMetadata = {
  localOnly?: boolean
  provider?: 'openai' | 'ollama' | 'llama.cpp'
  accountKey?: string | null
  connection?: ChatSaveOptions['connection']
  mode?: 'chat' | 'codex'
}
export type ChatSummary = ChatMetadata & {
  id: string
  model?: string
  title: string
  updatedAt?: string
  pinned?: boolean
  archived?: boolean
  projectId?: string | null
}
export type ChatChanges = Partial<Pick<ChatSummary, 'title' | 'pinned' | 'archived' | 'projectId'>>

export type LlamaPreview = {
  token: string
  sourceModel: string
  targetName: string
  localOnly: boolean
  turnCount: number
  projectId: string | null
}
export type LoadedChat = ChatMetadata & {
  exchanges: Exchange[]
  projectId?: string
  model?: string
  inheritedThrough?: string
}

type Result<T> = Promise<T | { error: string }>
type TurnSaveResult = MessageTimes & ChatMetadata & {
  title: string
  projectId?: string
  attachments?: AttachmentInfo[]
  needs_title: boolean
  updatedAt?: string
}

export type ChatGPTFailureReason = 'model-unavailable' | 'catalog-unavailable' | 'effort-unavailable' | 'speed-unavailable' | 'usage-limit'

type LocalRequest<C extends LocalConnection> = {
  chatId: string
  previousTurnId?: string
  connection: C
  model: string
  prompt: string
} & ((CodingScope & RepositoryContext) | { workspace?: never; projectId?: never })

export interface ChatBridge {
  askOllama(requestId: string, input: LocalRequest<OllamaConnection>): Result<{ reply: string } & OllamaUsage>
  askLlama(requestId: string, input: LocalRequest<LlamaConnection>): Result<{ reply: string } & OllamaUsage>
  askChatGPT(requestId: string, input: {
    chatId: string
    previousTurnId?: string
    accountKey: string
    model: string
    effort?: string
    speed?: Speed
    prompt: string
  }): Promise<({ reply: string } & ReplyUsage) | { error: string; reason?: ChatGPTFailureReason }>
  askRedstein(question: string, chatId: string, requestId: string, model: string, reasoningEffort: string | undefined, accountKey?: string, speed?: Speed): Result<{ reply: string } & ReplyUsage>
  onRedsteinUpdate(callback: (requestId: string, update: { delta: string } | { status: ReplyStatus }) => void): () => void
  stopRedstein(requestId: string): Promise<void>
  openChatSource(href: string): Promise<boolean>
  desktopChats: ProjectBridge & ProjectContextBridge & CanvasBridge & {
    image(chatId: string, turnId: string, position: number): Result<{ mime: string; data: string }>
    branch(chatId: string, turnId: string, question: string, model: string, files?: Attachment[]): Result<ChatSummary & { exchanges: Exchange[] }>
    list(workspace?: ProjectWorkspace): Result<{ chats: ChatSummary[] }>
    update(chatId: string, changes: ChatChanges, workspace?: ProjectWorkspace): Result<ChatSummary>
    moveToCoding(chatId: string, projectId: string): Result<ChatSummary>
    lockLocal(chatId: string, previousTurnId?: string, scope?: CodingScope & { connection?: 'llama-cpp-uncensored' }): Result<{ localOnly: true }>
    previewLlama(chatId: string, workspace: ProjectWorkspace): Result<LlamaPreview>
    cancelLlama(token: string): Promise<void>
    continueLlama(token: string): Result<ChatSummary>
    load(chatId: string, workspace?: ProjectWorkspace): Result<LoadedChat>
    bindChatGPT(chatId: string, accountKey: string, previousTurnId: string): Result<{ accountKey: string }>
    delete(chatId: string, workspace?: ProjectWorkspace): Result<{ deleted: boolean }>
    save(chatId: string, requestId: string, question: string, reply: string, model?: string, files?: Attachment[],
      projectId?: string, options?: ChatSaveOptions): Result<TurnSaveResult>
    generateTitle(chatId: string, turnId: string): Result<{ title: string }>
  }
}
