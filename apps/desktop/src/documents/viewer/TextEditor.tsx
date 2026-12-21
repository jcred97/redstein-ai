import { useEffect, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import Papa from 'papaparse'
import '../MarkdownContent.css'
import './TextEditor.css'

type EditorProps = {
  file: File
  format: 'text' | 'code' | 'markdown' | 'csv'
  onDirtyChange: (dirty: boolean) => void
}

type Source = { text: string; bom: boolean; endings: string[] }

function decode(buffer: ArrayBuffer): Source {
  const raw = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(buffer)
  if (/[\x00-\x08\x0e-\x1f\x7f]/.test(raw)) throw new Error('Binary content')
  const bom = raw.startsWith('\uFEFF')
  return {
    text: raw.slice(bom ? 1 : 0).replace(/\r\n?/g, '\n'),
    bom,
    endings: raw.match(/\r\n?|\n/g) ?? [],
  }
}

function saveCopy(filename: string, source: Source, text: string) {
  const name = filename.replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, '-')
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const extension = dot > 0 ? name.slice(dot) : ''
  const safe = /^\.(txt|md|markdown|csv|tsv|json|css|java|c|cpp|h|cs|go|rs|sql|yaml|yml|log|cls|trigger|ts|tsx|jsx)$/i.test(extension)
  let i = 0
  const body = text.replace(/\n/g, () => source.endings[i++] ?? source.endings[0] ?? '\n')
  const copy = new Blob([source.bom ? '\uFEFF' : '', body], { type: 'text/plain;charset=utf-8' })
  const link = document.createElement('a')
  link.download = stem + ' - copy' + extension + (safe ? '' : '.txt')
  link.href = URL.createObjectURL(copy)
  document.body.appendChild(link)
  try {
    link.click()
  } finally {
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  }
}

function TablePreview({ text, tsv }: { text: string; tsv: boolean }) {
  const { data, errors } = Papa.parse<string[]>(text, {
    delimiter: tsv ? '\t' : undefined, delimitersToGuess: [',', ';', '\t'], preview: 200,
  })
  if (errors.some(error => error.type === 'Quotes')) {
    return <p role="alert">Check the quotation marks in the source before previewing.</p>
  }
  return (
    <div className="file-text-preview" tabIndex={0}>
      <p>Preview limited to the first 200 rows and 50 columns.</p>
      <table aria-label="Table preview">
        <tbody>{data.map((row, i) => (
          <tr key={i}>{row.slice(0, 50).map((cell, j) => <td key={j}>{cell}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  )
}

export function TextEditor({ file, format, onDirtyChange }: EditorProps) {
  const [source, setSource] = useState<Source>()
  const [text, setText] = useState('')
  const [preview, setPreview] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  useEffect(() => {
    const reader = new FileReader()
    reader.onerror = () => setError('Could not read this file.')
    reader.onload = () => {
      try {
        const initial = decode(reader.result as ArrayBuffer)
        setSource(initial)
        setText(initial.text)
      } catch {
        setError('Choose a UTF-8 text file. Binary files and other encodings cannot be edited.')
      }
    }
    reader.readAsArrayBuffer(file)
    return () => reader.abort()
  }, [file])

  if (error) return <p role="alert">{error}</p>
  if (!source) return <p role="status">Reading file…</p>
  return (
    <div className="file-text-editor">
      <div className="file-text-tools">
        {(format === 'markdown' || format === 'csv') && (
          <button type="button" onClick={() => setPreview(!preview)}>{preview ? 'Edit source' : 'Preview'}</button>
        )}
        <span role="status">{notice || 'UTF-8'}</span>
        <button type="button" onClick={() => {
          try {
            saveCopy(file.name, source, text)
            setNotice('Download requested. Check the copy before closing.')
          } catch {
            setNotice('Could not download the copy. Try again.')
          }
        }}>Save a copy</button>
      </div>
      {!preview ? (
        <textarea aria-label="File content" value={text} spellCheck={false}
          wrap={format === 'code' || format === 'csv' ? 'off' : 'soft'}
          onChange={event => {
            const value = event.currentTarget.value
            setText(value)
            setNotice('')
            onDirtyChange(value !== source.text)
          }} />
      ) : format === 'csv' ? (
        <TablePreview text={text} tsv={/\.tsv$/i.test(file.name)} />
      ) : text.length > 100_000 ? (
        <p role="status">Markdown preview supports up to 100,000 characters. You can still edit the source.</p>
      ) : (
        <article className="file-text-preview markdown-content" aria-label="Markdown preview" tabIndex={0}>
          <Markdown skipHtml remarkPlugins={[remarkGfm]} components={{
            a: ({ children }) => <>{children}</>,
            img: ({ alt }) => alt || null,
          }}>{text}</Markdown>
        </article>
      )}
    </div>
  )
}
