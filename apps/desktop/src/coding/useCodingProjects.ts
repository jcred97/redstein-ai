import { useEffect, useRef, useState } from 'react'
import type { Project } from '../bridge/projects'

function sortedProjects(projects: Project[]) {
  const unique = new Map(projects.map(project => [project.id, project]))
  return [...unique.values()].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
}

export function useCodingProjects(active: boolean) {
  const [projects, setProjects] = useState<Project[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const savedDuringLoad = useRef<Project[] | null>(null)

  useEffect(() => {
    if (!active) return
    const saved: Project[] = []
    savedDuringLoad.current = saved
    setLoading(true)
    setError('')
    window.desktopChats.projects('coding').catch(() => ({ error: 'Could not load Coding projects.' })).then(result => {
      if (savedDuringLoad.current !== saved) return
      savedDuringLoad.current = null
      setLoading(false)
      if ('error' in result) setError(result.error)
      else setProjects(sortedProjects([...result.projects, ...saved]))
    })
    return () => { savedDuringLoad.current = null }
  }, [active, refresh])

  function applyProject(project: Project) {
    savedDuringLoad.current?.push(project)
    setProjects(current => sortedProjects([...current, project]))
  }

  async function renameProject(id: string, name: string) {
    const result = await window.desktopChats.renameProject(id, name, 'coding')
      .catch(() => ({ error: 'Could not rename the Coding project.' }))
    if ('error' in result) throw new Error(result.error)
    applyProject(result)
  }

  async function createProject(name: string) {
    const result = await window.desktopChats.createProject(name, 'coding')
      .catch(() => ({ error: 'Could not create the Coding project.' }))
    if ('error' in result) throw new Error(result.error)
    applyProject(result)
    return result
  }

  return { projects, loading, error, retry: () => setRefresh(value => value + 1), createProject, renameProject }
}
