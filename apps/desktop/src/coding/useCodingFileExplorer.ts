import { useEffect, useState } from 'react'
import type { Project, RepositoryEntry } from '../bridge/projects'

type FolderView = { expanded: Set<string>; selected: string }
type Sources = { project: Project; paths: string[]; error?: string }

export function useCodingFileExplorer(project: Project, open: boolean) {
  const [sources, setSources] = useState<Sources>()
  const [attempt, setAttempt] = useState(0)
  const [preferred, setPreferred] = useState('')
  const [views, setViews] = useState(new Map<string, FolderView>())

  useEffect(() => {
    setSources(undefined)
    if (!open) return
    let active = true
    window.codingRepository.sources(project.id)
      .catch(() => ({ error: 'Could not load source folders.' }))
      .then(result => {
        if (!active) return
        if ('error' in result) return setSources({ project, paths: [], error: result.error })
        const { paths } = result
        setViews(current => new Map([...current].filter(([path]) => paths.includes(path))))
        setPreferred(current => paths.includes(current) ? current : paths[0] ?? '')
        setSources({ project, paths })
      })
    return () => { active = false }
  }, [project, open, attempt])

  const loaded = sources?.project === project ? sources : undefined
  const paths = loaded?.paths ?? []
  const source = paths.includes(preferred) ? preferred : paths[0]
  const view = views.get(source) ?? { expanded: new Set<string>(), selected: '' }

  function update(change: Partial<FolderView>) {
    setViews(current => new Map(current).set(source, { ...view, ...change }))
  }

  function toggle(path: string) {
    const expanded = new Set(view.expanded)
    if (expanded.has(path)) expanded.delete(path)
    else expanded.add(path)
    update({ expanded })
  }

  return {
    loading: !loaded, error: loaded?.error, retry: () => setAttempt(value => value + 1),
    paths, source, chooseSource: setPreferred, ...view, toggle,
    select: (selected: string) => update({ selected }),
    collapse: () => update({ expanded: new Set() }),
  }
}

export function useDirectory(projectId: string, source: string, path: string) {
  const [result, setResult] = useState<{ entries: RepositoryEntry[] } | { error: string }>()
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    setResult(undefined)
    window.codingRepository.list(projectId, source, path)
      .catch(() => ({ error: 'Could not open this folder.' }))
      .then(value => { if (active) setResult(value) })
    return () => { active = false }
  }, [projectId, source, path, attempt])
  return { result, retry: () => setAttempt(value => value + 1) }
}
