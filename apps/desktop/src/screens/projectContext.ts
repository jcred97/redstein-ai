import type { Attachment, AttachmentInfo } from '../components/chat/attachmentFiles'

export type ProjectContext = {
  instructions: string
  files: (AttachmentInfo & { id: string })[]
}

type ContextResult = Promise<ProjectContext | { error: string }>

export interface ProjectContextBridge {
  projectContext(projectId: string): ContextResult
  saveInstructions(projectId: string, instructions: string): ContextResult
  addProjectFiles(projectId: string, files: Attachment[]): ContextResult
  removeProjectFile(projectId: string, fileId: string): ContextResult
  projectFile(projectId: string, fileId: string): Promise<Attachment | { error: string }>
}
