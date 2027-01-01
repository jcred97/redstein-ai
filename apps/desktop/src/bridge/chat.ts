import type { Attachment, AttachmentInfo, ChatGPTImage, LocalAttachment, SentFilePreview, SheetAttachment, SheetPreview, SheetSummary } from './attachments'
import type { Speed } from './models'
import type { CanvasBridge } from './canvas'
import type { ProjectBridge, ProjectContextBridge, ProjectWorkspace, RepositoryContext } from './projects'

export type ReplyStatus = 'thinking' | 'compacting' | 'searching' | 'finishing' | 'verifying' | 'reading' | 'requesting'
export type ActivityEvent = {
  stage: ReplyStatus | 'creatingImage' | 'started' | 'writing' | 'received' | 'stopped' | 'saving' | 'saved' | 'save-failed' | 'failed'
  at: number
}
export type ReplyUsage = {
  outputTokens?: number
  reportedSpeed?: 'standard' | 'fast' | 'ultrafast'
}

export type LocalUsage = {
  outputTokens?: number
  generationNs?: number
}

export type ReplyStatistics = {
  firstTokenMs?: number
  totalMs: number
} & (LocalUsage | (ReplyUsage & { requestedSpeed: Speed }))

export type MessageTimes = { questionAt?: string; replyAt?: string }
export type Exchange = MessageTimes & {
  replyImage?: boolean
  id: string
  question: string
  reply: string
  connection?: ChatSaveOptions['connection'] | OllamaConnection
  model?: string | null
  effort?: string | null
  attachments?: AttachmentInfo[]
  attachmentOnly?: boolean
  localFiles?: SentFilePreview[]
  localSheets?: SheetSummary[]
  activity?: ActivityEvent[]
  statistics?: ReplyStatistics
}

export type OllamaConnection = 'ollama' | 'ollama-uncensored'
export type LlamaConnection = 'llama-cpp' | 'llama-cpp-uncensored'
export type LocalConnection = OllamaConnection | LlamaConnection
type CodingScope = { workspace: 'coding'; projectId: string }

export type ChatSaveOptions = {
  replyImage?: boolean
  workspace?: 'coding'
  mode?: 'codex'
  connection: 'openai-api' | 'chatgpt' | LlamaConnection
  effort?: string
  accountKey?: string
  previousTurnId?: string
}
export type ChatMetadata = {
  localOnly?: boolean
  provider?: 'openai' | 'ollama' | 'llama.cpp'
  accountKey?: string | null
  connection?: ChatSaveOptions['connection'] | OllamaConnection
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

export type LocalImageRequest = { imageCheckpoint: string; imageSubject?: string }

type LocalRequest = Partial<LocalImageRequest> & {
  chatId: string
  previousTurnId?: string
  connection: LlamaConnection
  model: string
  prompt: string
} & ((CodingScope & RepositoryContext & { localFiles?: never }) |
  { workspace?: never; projectId?: never; localFiles?: LocalAttachment[] })

export interface ChatBridge {
  generateOpenAIImage(requestId: string, input: {
    chatId: string; prompt: string; model: string; previousTurnId?: string
  }): Result<{ reply: string; replyImage: true }>
  previewLocalSheet(file: SheetAttachment): Result<SheetPreview>
  askLlama(requestId: string, input: LocalRequest): Result<{ reply: string; replyImage?: boolean } & LocalUsage>
  askChatGPT(requestId: string, input: {
    chatGPTImages?: ChatGPTImage[]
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
    lockLocal(chatId: string, previousTurnId?: string, scope?: CodingScope & { connection: LlamaConnection }): Result<{ localOnly: true }>
    load(chatId: string, workspace?: ProjectWorkspace): Result<LoadedChat>
    bindChatGPT(chatId: string, accountKey: string, previousTurnId: string): Result<{ accountKey: string }>
    delete(chatId: string, workspace?: ProjectWorkspace): Result<{ deleted: boolean }>
    save(chatId: string, requestId: string, question: string, reply: string, model?: string, files?: Attachment[],
      projectId?: string, options?: ChatSaveOptions): Result<TurnSaveResult>
    generateTitle(chatId: string, turnId: string): Result<{ title: string }>
  }
}
