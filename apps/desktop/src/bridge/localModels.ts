export type LocalModelCategory = 'standard' | 'uncensored'

export type LocalModel = {
  id: string
  name: string
  fileName: string
  size: number
  architecture: string
  quantization?: string
  hasChatTemplate: boolean
  category: LocalModelCategory
  status: 'available' | 'missing' | 'changed'
}

export type LibraryResult = { models: LocalModel[] } | { error: string } | { cancelled: true }

export interface LocalModelLibrary {
  list(): Promise<LibraryResult>
  add(category: LocalModelCategory): Promise<LibraryResult>
  update(id: string, name: string, category: LocalModelCategory): Promise<LibraryResult>
  relink(id: string): Promise<LibraryResult>
  remove(id: string): Promise<LibraryResult>
}
