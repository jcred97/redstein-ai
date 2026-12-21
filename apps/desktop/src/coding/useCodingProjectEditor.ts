import { useEffect, useState } from 'react'
import type { CodingProjectSettings, Project } from '../bridge/projects'

export type EditorProps = {
  project: Project
  removeOnly?: boolean
  protectedProject: boolean
  onSaved: (project: Project) => void
  onRemoved: (id: string) => void
  close: () => void
}

export function useCodingProjectEditor({ project, removeOnly, protectedProject, onSaved, onRemoved, close }: EditorProps) {
  const { id } = project
  const [original, setOriginal] = useState<CodingProjectSettings>()
  const [name, setName] = useState(project.name)
  const [logo, setLogo] = useState(project.logo ?? null)
  const [paths, setPaths] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [attempt, setAttempt] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(!!removeOnly)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    window.codingRepository.read(id).catch(() => ({ error: 'Could not load project settings.' })).then(result => {
      if (!active) return
      setLoading(false)
      if ('error' in result) return setError(result.error)
      setOriginal(result)
      setName(result.name)
      setLogo(result.logo ?? null)
      setPaths(result.paths)
    })
    return () => {
      active = false
      void window.codingRepository.discard(id).catch(() => {})
    }
  }, [id, attempt])

  const trimmed = name.trim()
  const tooLong = Array.from(trimmed).length > 80
  const logoChanged = logo !== (original?.logo ?? null)
  const changed = original && (logoChanged || trimmed !== original.name || paths.length !== original.paths.length ||
    paths.some((path, i) => path !== original.paths[i]))
  const canSave = !!changed && !!trimmed && !tooLong && !busy

  function updatePaths(next: string[]) {
    setPaths(next)
    setError('')
  }

  async function run(action: 'add' | 'save' | 'remove') {
    if (!original || busy || (action === 'save' && !canSave)) return
    setError('')
    setBusy(true)
    try {
      const repository = window.codingRepository
      if (action === 'add') {
        const result = await repository.choose(id)
        if ('error' in result) return setError(result.error)
        if ('cancelled' in result) return
        if (paths.some(path => path.toLowerCase() === result.path.toLowerCase())) {
          return setError('This folder is already in the project.')
        }
        updatePaths([...paths, result.path])
        return
      }
      if (action === 'remove') {
        if (!confirming || protectedProject) return
        const result = await repository.remove(id)
        if ('error' in result) return setError(result.error)
        onRemoved(id)
      } else {
        const result = logoChanged
          ? await repository.save(id, trimmed, paths, logo)
          : await repository.save(id, trimmed, paths)
        if ('error' in result) return setError(result.error)
        onSaved({ id: result.id, name: result.name, logo: result.logo ?? null })
      }
      close()
    } catch {
      setError('Could not update the project. Try again.')
    } finally {
      setBusy(false)
    }
  }

  function cancel() {
    if (confirming && !removeOnly) {
      setConfirming(false)
      setError('')
    } else close()
  }

  function confirmRemoval() {
    if (protectedProject) return setError('Finish the active reply or clear this project’s draft before removing it.')
    setError('')
    setConfirming(true)
  }

  return {
    name, logo, paths, busy, error, loading, confirming, tooLong, canSave, ready: !!original,
    changeLogo(value: string | null) { setLogo(value); setError('') },
    cancel, confirmRemoval, run, updatePaths, retry: () => setAttempt(value => value + 1),
    changeName(value: string) { setName(value); setError('') },
  }
}
