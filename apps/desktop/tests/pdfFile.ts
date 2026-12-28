import type { TDocumentDefinitions } from 'pdfmake/interfaces'

export async function makePdf(document: TDocumentDefinitions) {
  const { default: pdf } = await import('pdfmake/build/pdfmake')
  const { default: fonts } = await import('pdfmake/build/vfs_fonts')
  pdf.addVirtualFileSystem(fonts)
  const blob = await pdf.createPdf(document).getBlob()
  return new File([blob], 'local.pdf', { type: 'application/pdf' })
}
