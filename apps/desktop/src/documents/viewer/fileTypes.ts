const formats = {
  text: ['txt', 'log'],
  markdown: ['md', 'markdown'],
  csv: ['csv', 'tsv'],
  code: [
    'js', 'jsx', 'mjs', 'cjs', 'ts', 'tsx', 'json', 'html', 'css', 'xml', 'yaml', 'yml',
    'py', 'java', 'cs', 'cpp', 'c', 'h', 'go', 'rs', 'rb', 'php', 'sql', 'cls', 'trigger',
  ],
  docx: ['docx'],
  xlsx: ['xlsx'],
  pdf: ['pdf'],
  image: ['png', 'jpg', 'jpeg', 'gif', 'webp'],
}

type Format = keyof typeof formats
const extensions = new Map<string, Format>()
for (const format of Object.keys(formats) as Format[]) {
  for (const extension of formats[format]) extensions.set(extension, format)
}

export const fileFilter = Array.from(extensions.keys(), extension => '.' + extension).join(',')
export type OpenFile = { file: File; format: Format }

export function checkFile(file: File): OpenFile | { error: string } {
  const extension = file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase()
  const format = file.name.includes('.') && extensions.get(extension)
  if (!format) return { error: 'Unsupported file type. Choose text, Markdown, code, CSV, DOCX, XLSX, PDF or a supported image.' }
  const limit = format === 'pdf' || format === 'image' ? 25
    : format === 'docx' || format === 'xlsx' ? 10 : 2
  if (file.size > limit * 1024 * 1024) return { error: `Choose a file of this type up to ${limit} MiB.` }
  return { file, format }
}
