export type CanvasDocument = {
  id: string
  title: string
  content: string
  version: number
  updatedAt: string
}

export type DocumentSummary = Omit<CanvasDocument, 'content'>
export type CanvasSeed = { title: string; content: string; key: string }

type Result<T> = Promise<T | { error: string }>

export interface CanvasBridge {
  documents(projectId: string): Result<{ documents: DocumentSummary[] }>
  createDocument(projectId: string, title: string, content: string): Result<CanvasDocument>
  document(projectId: string, documentId: string): Result<CanvasDocument>
  saveDocument(projectId: string, documentId: string, title: string, content: string, version: number): Result<CanvasDocument>
  deleteDocument(projectId: string, documentId: string, version: number): Result<{ deleted: boolean }>
}
