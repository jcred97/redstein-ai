import type { Attachment, AttachmentInfo } from './attachments'

export type Project = { id: string; name: string }

export type ProjectContext = {
  instructions: string
  files: (AttachmentInfo & { id: string })[]
}

type ContextResult = Promise<ProjectContext | { error: string }>

export interface ProjectBridge {
  projects(): Promise<{ projects: Project[] } | { error: string }>
  createProject(name: string): Promise<Project | { error: string }>
  renameProject(id: string, name: string): Promise<Project | { error: string }>
  deleteProject(id: string): Promise<{ deleted: boolean } | { error: string }>
}

export interface ProjectContextBridge {
  projectContext(projectId: string): ContextResult
  saveInstructions(projectId: string, instructions: string): ContextResult
  addProjectFiles(projectId: string, files: Attachment[]): ContextResult
  removeProjectFile(projectId: string, fileId: string): ContextResult
  projectFile(projectId: string, fileId: string): Promise<Attachment | { error: string }>
}
