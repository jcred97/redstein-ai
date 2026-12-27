import type { Project } from '../bridge/projects'
import { FileCodeBlock } from '../documents/MarkdownCode'
import { useCodingFileExplorer, useDirectory } from './useCodingFileExplorer'
import './CodingFileExplorer.css'

type ExplorerProps = {
  project: Project
  open: boolean
  canAttach: boolean
  onAttach: (source: string, paths: Set<string>) => void
  onClose: () => void
}

const icons = {
  files: 'M8 14V2h6l4 4v8H8Zm6-12v4h4M5 6H2v12h10v-1',
  collapse: 'm6 3 4 4 4-4M6 17l4-4 4 4',
  close: 'm4 4 12 12M4 16 16 4',
  lock: 'M4 9h12v9H4Zm2 0V6a4 4 0 1 1 8 0v3m-4 4v1',
  folder: 'M2 16V4h6l2 2h8v10H2Z',
  open: 'M2 16V4h6l2 2h7v3M2 16l3-7h14l-3 7H2Z',
  arrow: 'm7 4 6 6-6 6',
  file: 'M4 2h8l4 4v12H4Zm8 0v4h4M7 10h6m-6 4h4',
}

function Icon({ name }: { name: keyof typeof icons }) {
  return (
    <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none"
      stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" className={`explorer-${name}`}>
      <path d={icons[name]} />
    </svg>
  )
}

function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return <div role="alert">{message}<button type="button" onClick={retry}>Retry</button></div>
}

type DirectoryProps = {
  projectId: string
  path: string
  explorer: ReturnType<typeof useCodingFileExplorer>
}

function Directory({ projectId, path, explorer }: DirectoryProps) {
  const { result, retry } = useDirectory(projectId, explorer.source, path)
  if (!result) return <p role="status">Loading folder…</p>
  if ('error' in result) return <LoadError message={result.error} retry={retry} />
  if (!result.entries.length) return <p>Empty folder</p>
  return (
    <ul>
      {result.entries.map(({ name, kind }) => {
        const relative = path ? `${path}/${name}` : name
        const folder = kind === 'directory'
        const expanded = folder && explorer.expanded.has(relative)
        return (
          <li key={name}>
            {!folder && (
              <input type="checkbox" aria-label={`Select ${relative}`}
                checked={explorer.checkedFiles.has(relative)} onChange={() => explorer.toggleFile(relative)} />
            )}
            <button type="button" title={relative}
              aria-expanded={folder ? expanded : undefined}
              aria-current={!folder && explorer.selected === relative ? 'true' : undefined}
              onClick={() => folder ? explorer.toggle(relative) : explorer.openPreview(relative)}>
              {folder ? <><Icon name="arrow" /><Icon name={expanded ? 'open' : 'folder'} /></> : <Icon name="file" />}
              <bdi>{name}</bdi>
            </button>
            {expanded && <Directory projectId={projectId} path={relative} explorer={explorer} />}
          </li>
        )
      })}
    </ul>
  )
}

export function CodingFileExplorer({ project, open, onClose, canAttach, onAttach }: ExplorerProps) {
  const explorer = useCodingFileExplorer(project, open)
  if (!open) return null
  const { paths, source, expanded, selected, preview, loading, error, retry } = explorer
  const count = explorer.checkedFiles.size
  const names = paths.map(path => path.split('\\').at(-1))
  return (
    <aside className="coding-file-explorer" id="coding-file-explorer" aria-label="File explorer"
      onKeyDown={event => {
        if (event.key !== 'Escape') return
        event.stopPropagation()
        onClose()
      }}>
      <header>
        <Icon name="files" /><strong>Files</strong>
        <button type="button" aria-label="Collapse all folders" title="Collapse all folders"
          disabled={!expanded.size} onClick={explorer.collapse}><Icon name="collapse" /></button>
        <button type="button" aria-label="Close files" title="Close files (Esc)" onClick={onClose}><Icon name="close" /></button>
      </header>
      {source && (
        <div className="explorer-source">
          <Icon name="open" />
          <select aria-label="Source folder" title={source} value={source} onChange={event => explorer.chooseSource(event.target.value)}>
            {paths.map((path, index) => (
              <option key={path} value={path}>
                {names.indexOf(names[index]) === names.lastIndexOf(names[index]) ? names[index] : path}
                {index === 0 && ' · Primary'}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="explorer-tree">
        {loading ? <p role="status">Loading source folders…</p> :
          error ? <LoadError message={error} retry={retry} /> :
          source ? <Directory key={source} projectId={project.id} path="" explorer={explorer} /> :
          <p>No source folders yet.</p>}
      </div>
      {preview && (
        <section className="explorer-preview" aria-label="File preview">
          <header>
            <Icon name="lock" /><strong>Read-only preview</strong>
            <button type="button" aria-label="Close preview" title="Close preview" onClick={explorer.closePreview}>
              <Icon name="close" />
            </button>
          </header>
          <bdi title={preview.path}>{preview.path}</bdi>
          {!preview.result ? <p role="status">Loading preview…</p> :
            'error' in preview.result ? <LoadError message={preview.result.error} retry={() => explorer.openPreview(preview.path)} /> :
            preview.result.text ? <FileCodeBlock path={preview.path} text={preview.result.text} /> :
            <p role="status">Empty file</p>}
        </section>
      )}
      <footer>
        {!preview && <div aria-live="polite">{selected}</div>}
        {count > 0 && (
          <span className="explorer-selection">
            <output>{count} {count === 1 ? 'file' : 'files'} selected</output>
            <button type="button" onClick={explorer.clearFiles}>Clear selection</button>
          </span>
        )}
        {count > 0 && (
          <button type="button" className="explorer-attach" disabled={!canAttach} onClick={() => {
            onAttach(source, explorer.checkedFiles)
            explorer.clearFiles()
          }}>Attach selected files</button>
        )}
        <span><Icon name="lock" />Browsing and previews stay local</span>
      </footer>
    </aside>
  )
}
