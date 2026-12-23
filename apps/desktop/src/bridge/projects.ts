import type { Attachment, AttachmentInfo } from './attachments'

export type Project = { id: string; name: string; pinned?: boolean; section?: string | null; logo?: string | null }
export type ProjectOrganization = { pinned: boolean } | { section: string | null }
export type ProjectWorkspace = 'chat' | 'coding'

export type CodingProjectSettings = Project & { paths: string[] }
export type RepositoryEntry = { name: string; kind: 'directory' | 'file' }
export type ReviewedFile = { source: string; path: string; reviewedText: string }
export type RepositoryContext =
  | { contextFiles?: ReviewedFile[]; accessId?: never }
  | { accessId: string; contextFiles?: never }
export type RepositoryDestination = {
  connection: 'chatgpt' | 'openai-api' | 'ollama' | 'ollama-uncensored' | 'llama-cpp' | 'llama-cpp-uncensored'
  accountKey?: string
}
export type RepositoryTrust = { sources: string[]; connection: RepositoryDestination['connection']; label: string }
export type RepositoryAccess = {
  mode: 'once' | 'trust' | 'trusted'
  chatId: string
  destination: RepositoryDestination
  identity: string
  cloudConsent: boolean
}
export type ExplorationProgress = { requestId: string; folders: number; skipped: number; selected: number }
export type ExplorationResult = { files: ReviewedFile[]; folders: number; skipped: number; limited: boolean; jsonLimit: number }
type Result<T> = Promise<T | { error: string }>

export interface CodingRepositoryBridge {
  codingRepository: {
    chooseNew(draftId: string): Result<{ path: string } | { cancelled: true }>
    discardNew(draftId: string): Result<{ discarded: true }>
    create(draftId: string, name: string, paths: string[], logo: string): Result<Project>
    sources(projectId: string): Result<{ paths: string[] }>
    access(projectId: string, destination: RepositoryDestination): Result<{ identity: string; label: string; trusted: string[] }>
    trust(projectId: string): Result<{ trust: RepositoryTrust | null }>
    revokeTrust(projectId: string): Result<{ trust: null }>
    explore(projectId: string, requestId: string, sources: string[], question: string,
      manual: { source: string; path: string }[], access?: RepositoryAccess): Result<ExplorationResult | { accessId: string }>
    cancelExplore(projectId: string, requestId: string): Result<{ cancelled: boolean }>
    onExploreProgress(callback: (event: ExplorationProgress) => void): () => void
    list(projectId: string, sourcePath: string, relativePath: string): Result<{ entries: RepositoryEntry[] }>
    preview(projectId: string, sourcePath: string, relativePath: string): Result<{ text: string }>
    organize(projectId: string, change: ProjectOrganization): Result<Project>
    archiveChats(projectId: string): Result<{ archivedIds: string[] }>
    read(projectId: string): Result<CodingProjectSettings>
    choose(projectId: string): Result<{ path: string } | { cancelled: true }>
    save(projectId: string, name: string, paths: string[], logo?: string | null): Result<CodingProjectSettings>
    discard(projectId: string): Result<{ discarded: true }>
    remove(projectId: string): Result<{ deleted: true }>
  }
}

export type ProjectContext = {
  instructions: string
  files: (AttachmentInfo & { id: string })[]
}

type ContextResult = Promise<ProjectContext | { error: string }>

export interface ProjectBridge {
  projects(workspace?: ProjectWorkspace): Promise<{ projects: Project[] } | { error: string }>
  createProject(name: string, workspace?: ProjectWorkspace, logo?: string | null): Promise<Project | { error: string }>
  renameProject(id: string, name: string, workspace?: ProjectWorkspace): Promise<Project | { error: string }>
  deleteProject(id: string): Promise<{ deleted: boolean } | { error: string }>
}

export interface ProjectContextBridge {
  projectContext(projectId: string): ContextResult
  saveInstructions(projectId: string, instructions: string): ContextResult
  addProjectFiles(projectId: string, files: Attachment[]): ContextResult
  removeProjectFile(projectId: string, fileId: string): ContextResult
  projectFile(projectId: string, fileId: string): Promise<Attachment | { error: string }>
}
