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
  const createdDuringLoad = useRef<Project[] | null>(null)

  useEffect(() => {
    if (!active) return
    const created: Project[] = []
    createdDuringLoad.current = created
    setLoading(true)
    setError('')
    window.desktopChats.projects('coding').catch(() => ({ error: 'Could not load Coding projects.' })).then(result => {
      if (createdDuringLoad.current !== created) return
      createdDuringLoad.current = null
      setLoading(false)
      if ('error' in result) setError(result.error)
      else setProjects(sortedProjects([...result.projects, ...created]))
    })
    return () => { createdDuringLoad.current = null }
  }, [active, refresh])

  async function createProject(name: string) {
    const result = await window.desktopChats.createProject(name, 'coding')
      .catch(() => ({ error: 'Could not create the Coding project.' }))
    if ('error' in result) throw new Error(result.error)
    createdDuringLoad.current?.push(result)
    setProjects(current => sortedProjects([...current, result]))
    return result
  }

  return { projects, loading, error, retry: () => setRefresh(value => value + 1), createProject }
}
