export type ImportSheet = {
  name: string
  pdf?: { pagesWithoutText: number[] }
  rows: Array<{ rowNumber: number; cells: string[]; sourcePage?: number }>
}
