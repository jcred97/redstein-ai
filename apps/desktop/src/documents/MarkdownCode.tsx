import { isValidElement, memo, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { refractor } from 'refractor'
import apex from 'refractor/apex'
import powershell from 'refractor/powershell'
import tsx from 'refractor/tsx'
import { codeLanguageForFile } from './codeLanguage'
import './MarkdownContent.css'

refractor.register(apex)
refractor.register(powershell)
refractor.register(tsx)
refractor.languages.insertBefore('apex', 'keyword', {
  builtin: /\b(?:Blob|Boolean|Date|Datetime|Decimal|Double|Id|Integer|Long|Object|String|Time)\b/i,
})

type Token = ReturnType<typeof refractor.highlight>['children'][number]

function lineNumber(line: number) {
  return <span key={line} className="markdown-line-number" aria-hidden="true" data-line={line} />
}

type CodeProps = { language: string, source: string, file?: boolean }

const NumberedCode = memo(function NumberedCode({ language, source, file }: CodeProps) {
  const lines = source.split(/\r\n?|\n/)
  const lineCount = Math.max(1, lines.length - (lines.at(-1) === '' ? 1 : 0))
  let line = 1

  function renderText(text: string): ReactNode {
    if (!/[\r\n]/.test(text)) return text
    const parts: ReactNode[] = []
    let start = 0
    for (const match of text.matchAll(/\r\n?|\n/g)) {
      const end = match.index + match[0].length
      parts.push(text.slice(start, end))
      start = end
      if (line < lineCount) parts.push(lineNumber(++line))
    }
    parts.push(text.slice(start))
    return parts
  }

  function renderToken(token: Token, index: number): ReactNode {
    if (token.type === 'text') return renderText(token.value)
    if (token.type !== 'element') return null
    const classes = token.properties.className
    return (
      <span key={index} className={Array.isArray(classes) ? classes.join(' ') : undefined}>
        {token.children.map(renderToken)}
      </span>
    )
  }

  let content: ReactNode
  const canHighlight = source.length <= 50_000 && lines.every(text => text.length <= 4_096)
  if (canHighlight && language && refractor.registered(language)) {
    try {
      content = refractor.highlight(source, language).children.map(renderToken)
    } catch {
      line = 1
      content = renderText(source)
    }
  } else {
    content = renderText(source)
  }
  return (
    <pre tabIndex={file ? 0 : undefined} style={{ '--line-digits': String(lineCount).length } as CSSProperties}>
      <code className={language ? 'language-' + language : undefined}>{lineNumber(1)}{content}</code>
    </pre>
  )
})

const languageNames: Record<string, string> = {
  plain: 'Plain text', plaintext: 'Plain text', text: 'Plain text', txt: 'Plain text',
  js: 'JavaScript', javascript: 'JavaScript', ts: 'TypeScript', typescript: 'TypeScript',
  jsx: 'JSX', tsx: 'TSX', py: 'Python', rb: 'Ruby', kt: 'Kotlin', kts: 'Kotlin',
  cs: 'C#', csharp: 'C#', dotnet: 'C#', cpp: 'C++', objc: 'Objective-C', objectivec: 'Objective-C',
  html: 'HTML', xml: 'XML', svg: 'SVG', css: 'CSS', scss: 'SCSS', php: 'PHP',
  json: 'JSON', sql: 'SQL', soql: 'SOQL', md: 'Markdown', yaml: 'YAML', yml: 'YAML',
  sh: 'Shell', powershell: 'PowerShell', ini: 'INI', vbnet: 'VB.NET',
}

function languageLabel(language: string) {
  if (!language) return 'Plain text'
  if (Object.hasOwn(languageNames, language)) return languageNames[language]
  return language[0].toUpperCase() + language.slice(1)
}

function CopyCode({ source }: { source: string }) {
  const [feedback, setFeedback] = useState('')
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  async function copy() {
    try {
      await navigator.clipboard.writeText(source)
      setFeedback('Copied')
    } catch {
      setFeedback('Could not copy')
    }
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setFeedback(''), 2500)
  }

  return (
    <button type="button" aria-label="Copy code" title="Copy code" onClick={copy}>
      <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none"
        stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        {feedback === 'Copied' ? <path d="m3 10 5 5 9-10" /> : <>
          <rect x="7" y="7" width="10" height="11" rx="2" />
          <path d="M12.5 4V3.5A1.5 1.5 0 0 0 11 2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2" />
        </>}
      </svg>
      <span role="status">{feedback || 'Copy'}</span>
    </button>
  )
}

export function MarkdownCodeBlock({ children }: { children?: ReactNode }) {
  if (!isValidElement<{ className?: string, children?: ReactNode }>(children)
    || typeof children.props.children !== 'string') return <pre>{children}</pre>

  const { className, children: source } = children.props
  const language = className?.match(/^language-(\S+)/)?.[1].toLowerCase() ?? ''
  return <CodeBlock source={source} language={language} />
}

export function FileCodeBlock({ path, text }: { path: string, text: string }) {
  return <CodeBlock key={path} source={text} language={codeLanguageForFile(path)} file />
}

function CodeBlock({ language, source, file }: CodeProps) {
  const [wrapped, setWrapped] = useState(false)
  const classes = file ? 'markdown-code-block markdown-content file-code-block' : 'markdown-code-block'
  return (
    <div className={wrapped ? classes + ' is-wrapped' : classes}>
      <div className="markdown-code-header">
        <span>{languageLabel(language)}</span>
        <button type="button" className="markdown-code-wrap" aria-label="Word wrap" aria-pressed={wrapped}
          title={wrapped ? 'Disable word wrap' : 'Enable word wrap'} onClick={() => setWrapped(value => !value)}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none"
            stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M2 4h16M2 9h13a3 3 0 0 1 0 6h-4m2-2-2 2 2 2M2 15h5" />
          </svg>
        </button>
        <CopyCode source={file ? source : source.replace(/\n$/, '')} />
      </div>
      <NumberedCode language={language} source={source} file={file} />
    </div>
  )
}
