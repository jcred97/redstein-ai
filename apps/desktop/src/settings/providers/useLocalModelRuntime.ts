import { useEffect, useRef, useState } from 'react'
import type { LocalBackend, LocalModelLibrary, RuntimeStatus } from '../../bridge/localModels'

export function useLocalModelRuntime(library: LocalModelLibrary) {
  const [status, setStatus] = useState<RuntimeStatus>()
  const [savingIdle, setSavingIdle] = useState(false)
  const [idleError, setIdleError] = useState('')
  const revision = useRef(0)

  useEffect(() => {
    if (savingIdle || status?.phase === 'idle') return
    const current = revision.current
    let disposed = false
    async function read() {
      const snapshot = await library.runtimeStatus().catch(() => ({
        ...status, phase: status?.phase ?? 'idle', error: 'Could not check the model. Reopen Local settings to retry.',
      }))
      if (disposed || current !== revision.current) return
      if (snapshot.phase === 'idle') revision.current++
      setStatus({ ...snapshot })
    }
    const timer = status ? window.setTimeout(read, 1000) : undefined
    if (!status) void read()
    return () => {
      disposed = true
      window.clearTimeout(timer)
    }
  }, [library, status, savingIdle])

  async function setIdleMinutes(minutes: number) {
    setSavingIdle(true)
    setIdleError('')
    try {
      const result = await library.setIdleMinutes(minutes)
      if (result.error || result.idleMinutes !== minutes) {
        setIdleError(result.error || 'Could not save the idle timeout. Try again.')
        return
      }
      revision.current++
      setStatus(result)
    } catch {
      setIdleError('Could not save the idle timeout. Try again.')
    } finally {
      setSavingIdle(false)
    }
  }

  async function run(next: RuntimeStatus, request: () => Promise<RuntimeStatus>) {
    const current = ++revision.current
    setStatus({ idleMinutes: status?.idleMinutes, ...next })
    const result = await request().catch(async () => {
      const snapshot = await library.runtimeStatus().catch(() => status)
      return { ...snapshot, phase: snapshot?.phase ?? 'idle', error: 'Could not confirm the model change. Try again.' }
    })
    if (current !== revision.current) return
    revision.current++
    setStatus({ idleMinutes: status?.idleMinutes, ...result })
  }

  return {
    status, savingIdle, idleError, setIdleMinutes,
    load: (id: string, backend: LocalBackend | 'auto', vision = false) =>
      run({ phase: 'loading', id, backend: backend === 'auto' ? undefined : backend },
        () => vision ? library.load(id, backend, true) : library.load(id, backend)),
    unload: () => run({ ...status, phase: 'unloading' }, () => library.unload()),
  }
}
