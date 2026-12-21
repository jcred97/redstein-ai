import { useEffect, useRef, useState } from 'react'
import type { Project, ProjectOrganization } from '../bridge/projects'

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
  const organizing = useRef(new Set<string>())
  const changedDuringLoad = useRef<Set<string> | null>(null)

  useEffect(() => {
    if (!active) return
    const changed = new Set<string>()
    changedDuringLoad.current = changed
    setLoading(true)
    setError('')
    window.desktopChats.projects('coding').catch(() => ({ error: 'Could not load Coding projects.' })).then(result => {
      if (changedDuringLoad.current !== changed) return
      changedDuringLoad.current = null
      setLoading(false)
      if ('error' in result) setError(result.error)
      else setProjects(current => sortedProjects([
        ...result.projects.filter(project => !changed.has(project.id)),
        ...current.filter(project => changed.has(project.id)),
      ]))
    })
    return () => { changedDuringLoad.current = null }
  }, [active, refresh])

  function applyProject(project: Project) {
    changedDuringLoad.current?.add(project.id)
    setProjects(current => sortedProjects([...current, {
      ...current.find(item => item.id === project.id), ...project,
    }]))
  }

  async function organize(id: string, change: ProjectOrganization) {
    if (organizing.current.has(id)) throw new Error('Wait for the previous project change to finish.')
    organizing.current.add(id)
    try {
      const result = await window.codingRepository.organize(id, change)
        .catch(() => ({ error: 'Could not update the project. Try again.' }))
      if ('error' in result) throw new Error(result.error)
      changedDuringLoad.current?.add(id)
      setProjects(current => current.map(project => project.id === id
        ? { ...project, pinned: result.pinned, section: result.section } : project))
    } finally {
      organizing.current.delete(id)
    }
  }

  function forgetProject(id: string) {
    changedDuringLoad.current?.add(id)
    setProjects(current => current.filter(project => project.id !== id))
  }

  async function createProject(name: string, logo: string) {
    const result = await window.desktopChats.createProject(name, 'coding', logo)
      .catch(() => ({ error: 'Could not create the Coding project.' }))
    if ('error' in result) throw new Error(result.error)
    applyProject(result)
    return result
  }

  return { projects, loading, error, retry: () => setRefresh(value => value + 1), createProject, applyProject, forgetProject, organize }
}
